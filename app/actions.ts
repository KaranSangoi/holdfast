"use server";

import { getBack } from "@/engine/compare";
import { postMessage } from "@/engine/messages";
import { clearTests, type Mode, setMode, setReceiver } from "@/lab/controls";
import { sample, type SampleKind } from "@/lab/samples";
import { openSend, queue } from "@/lab/sender";
import { startTest, stopTest, TEST_NAMES, type TestName } from "@/lab/tests";
import { currentWorkspace } from "@/lib/current";
import { pool, row, rows, transaction } from "@/lib/db";
import { problemWithUrl } from "@/lib/safe-http";
import { type SourceName, SOURCES } from "@/lib/sources";
import { refreshStatus } from "@/lib/status";
import { newSecret } from "@/lib/workspace";

/** Every button on the screens ends up here. Each checks its own input, because anyone can call it. */
export type Result = { ok: true; text: string; tone?: "amber" } | { ok: false; text: string };
const yes = (text: string): Result => ({ ok: true, text });
const headsUp = (text: string): Result => ({ ok: true, text, tone: "amber" });
const no = (text: string): Result => ({ ok: false, text });
const updates = (n: number) => `${n.toLocaleString("en-IN")} ${n === 1 ? "update" : "updates"}`;
const isId = (v: unknown): v is string => typeof v === "string" && /^[0-9a-f-]{36}$/.test(v);
const MOST = 1_000;

/* ---------------------------------------------------------------- updates */

export async function getMissedBack(ids?: string[]): Promise<Result> {
  const w = await currentWorkspace();
  if (ids && (!Array.isArray(ids) || !ids.every(isId) || ids.length > MOST)) return no("Pick the updates again.");
  const n = await transaction((db) => getBack(db, w.id, ids));
  return n ? yes(`Getting ${updates(n)} back. Paid orders go first.`) : no("Those were already on their way.");
}

/** The two answers a person can give about a held update. */
export async function decide(deliveryId: string, answer: "send" | "leave" | "there"): Promise<Result> {
  const w = await currentWorkspace();
  if (!isId(deliveryId)) return no("Open the update again.");
  return transaction(async (db) => {
    const set = {
      send: "status = 'waiting', sure = true, tries = 0, next_at = now(), last_result = null, held_for = null, note = null",
      leave: "status = 'closed', note = 'You decided not to send it.'",
      there: "status = 'arrived', arrived_at = now(), held_for = null, note = 'You found it there and told us.'",
    }[answer];
    if (!set) return no("Pick one of the two answers.");
    const d = await row<{ event_id: string; app: string }>(
      `update deliveries d set ${set} from apps a where d.id = $1 and d.workspace_id = $2 and d.status = 'held' and a.id = d.app_id
       returning d.event_id, a.name app`,
      [deliveryId, w.id],
      db,
    );
    if (!d) return no("That one was already dealt with.");
    const said = { send: "You chose to send it", leave: "You chose not to send it", there: "You found it there" }[answer];
    await db.query("insert into attempts (delivery_id, ms, result, reply) values ($1, 0, 'person', $2)", [deliveryId, said]);
    await refreshStatus(db, [d.event_id]);
    return yes(answer === "send" ? `Sending it to ${d.app}.` : answer === "there" ? "Marked as arrived. We won’t send it again." : `Left out. ${d.app} won’t get it.`);
  });
}

/** Sends updates to their apps once more, whether they arrived before or not. */
export async function sendAgain(eventIds: string[], deliveryId?: string): Promise<Result> {
  const w = await currentWorkspace();
  if (!Array.isArray(eventIds) || !eventIds.length || !eventIds.every(isId) || eventIds.length > MOST) return no("Pick the updates again.");
  if (deliveryId !== undefined && !isId(deliveryId)) return no("Open the update again.");
  return transaction(async (db) => {
    const again = await rows<{ id: string; event_id: string }>(
      `update deliveries set status = 'waiting', sure = true, tries = 0, next_at = now(), last_result = null, held_for = null, note = null, arrived_at = null
       where workspace_id = $1 and event_id = any($2) and ($3::uuid is null or id = $3) and status in ('arrived', 'held', 'closed') returning id, event_id`,
      [w.id, eventIds, deliveryId ?? null],
      db,
    );
    await db.query("insert into attempts (delivery_id, ms, result, reply) select unnest($1::uuid[]), 0, 'person', 'You sent it again'", [again.map((a) => a.id)]);
    const missed = deliveryId ? 0 : await getBack(db, w.id, eventIds);
    const ids = [...new Set(again.map((a) => a.event_id))];
    if (ids.length) await refreshStatus(db, ids);
    const n = ids.length + missed;
    return n ? yes(`Sending ${updates(n)} again.`) : no("Those are already on their way.");
  });
}

/** Clears the good news from the top of the page. The outages stay in the list of past ones. */
export async function gotIt(): Promise<Result> {
  const w = await currentWorkspace();
  await pool.query("update outages set seen_at = now() where workspace_id = $1 and finished_at is not null and seen_at is null", [w.id]);
  return yes("");
}

export async function checkNow(): Promise<Result> {
  const w = await currentWorkspace();
  const n = await rows("update apps set next_check_at = now() where workspace_id = $1 and state = 'down' returning id", [w.id]);
  return n.length ? yes("Checking now.") : yes("It’s already back.");
}

export async function compareNow(): Promise<Result> {
  const w = await currentWorkspace();
  await pool.query("update workspaces set compare_at = now() where id = $1 and receiver_on", [w.id]);
  return yes("Comparing our list with the senders’.");
}

/* ------------------------------------------------------------ connections */

const ASK_AFTER = [0, 30, 60, 240];

export async function saveAskAfter(minutes: number): Promise<Result> {
  const w = await currentWorkspace();
  if (!ASK_AFTER.includes(minutes)) return no("Pick one from the list.");
  await pool.query("update workspaces set ask_after_minutes = $2 where id = $1", [w.id, minutes]);
  return yes(minutes ? "Saved." : "Saved. We’ll always ask you first.");
}

export async function saveSourceSecret(source: SourceName, secret: string): Promise<Result> {
  const w = await currentWorkspace();
  const value = String(secret ?? "").trim();
  if (!SOURCES.includes(source)) return no("No such sender.");
  if (value.length < 8 || value.length > 200) return no("That secret looks too short. Copy the whole thing.");
  await pool.query("update sources set secret = $3, rejected = 0, rejected_at = null where workspace_id = $1 and name = $2", [w.id, source, value]);
  return yes("Saved. New updates are checked with this secret.");
}

export type AppInput = { name: string; url: string; lookupUrl: string; makesOrders: boolean; skipsRepeats: boolean };
export type AppErrors = Partial<Record<"name" | "url" | "lookupUrl", string>>;
const MOST_APPS = 10;

export async function saveApp(id: string | null, input: AppInput): Promise<{ errors: AppErrors } | Result> {
  const w = await currentWorkspace();
  const name = String(input.name ?? "").trim();
  const url = String(input.url ?? "").trim();
  const lookupUrl = String(input.lookupUrl ?? "").trim();
  const others = await rows<{ id: string; name: string }>("select id, name from apps where workspace_id = $1", [w.id]);
  const errors: AppErrors = {};
  if (!name) errors.name = "Give it a name, like Store or Email.";
  else if (name.length > 40) errors.name = "Keep the name under 40 letters.";
  else if (others.some((o) => o.id !== id && o.name.toLowerCase() === name.toLowerCase())) errors.name = "You already have an app with this name.";
  const badUrl = problemWithUrl(url);
  if (badUrl) errors.url = url ? badUrl : "Where should we send updates?";
  const badLookup = lookupUrl ? problemWithUrl(lookupUrl) : undefined;
  if (badLookup) errors.lookupUrl = badLookup;
  if (Object.keys(errors).length) return { errors };
  if (id === null) {
    if (others.length >= MOST_APPS) return no(`You can connect up to ${MOST_APPS} apps.`);
    await pool.query("insert into apps (workspace_id, name, url, secret, lookup_url, makes_orders, skips_repeats) values ($1, $2, $3, $4, $5, $6, $7)", [
      w.id, name, url, newSecret(), lookupUrl || null, !!input.makesOrders, !!input.skipsRepeats,
    ]);
    return yes(`${name} is connected. It gets every update from now on.`);
  }
  if (!isId(id)) return no("Open the app again.");
  await pool.query("update apps set name = $3, url = $4, lookup_url = $5, makes_orders = $6, skips_repeats = $7 where id = $1 and workspace_id = $2 and test_mode is null", [
    id, w.id, name, url, lookupUrl || null, !!input.makesOrders, !!input.skipsRepeats,
  ]);
  return yes("Saved.");
}

export async function removeApp(id: string): Promise<Result> {
  const w = await currentWorkspace();
  if (!isId(id)) return no("Open the app again.");
  return transaction(async (db) => {
    const events = await rows<{ event_id: string }>("select event_id from deliveries where app_id = $1 and workspace_id = $2 and status <> 'arrived'", [id, w.id], db);
    const gone = await row<{ name: string }>("delete from apps where id = $1 and workspace_id = $2 and test_mode is null returning name", [id, w.id], db);
    if (!gone) return no("The test apps stay, so that Try it out keeps working.");
    if (events.length) await refreshStatus(db, events.map((e) => e.event_id));
    return yes(`${gone.name} is removed.`);
  });
}

export async function saveMessageUrl(value: string): Promise<Result> {
  const w = await currentWorkspace();
  const url = String(value ?? "").trim();
  if (!url) {
    await pool.query("update workspaces set message_url = null where id = $1", [w.id]);
    return yes("Turned off. Messages still show up here.");
  }
  const problem = problemWithUrl(url);
  if (problem) return no(problem);
  if (!/(^|\.)(slack\.com|discord\.com)$/.test(new URL(url).hostname)) return no("Use an incoming webhook address from Slack or Discord.");
  if (!(await postMessage(url, "Holdfast is connected. You’ll hear from us here when something needs you."))) return no("We tried it and the message didn’t get through. Check the address.");
  await pool.query("update workspaces set message_url = $2 where id = $1", [w.id, url]);
  return yes("Connected. We just sent you a message there.");
}

/* ------------------------------------------------------------- try it out */

const KINDS: SampleKind[] = ["mixed", "order", "refund", "stock", "address", "code"];

const busy = (workspaceId: string) => row("select 1 from lab_runs where workspace_id = $1 and finished_at is null", [workspaceId]);

export async function runTest(test: TestName | "all"): Promise<Result> {
  const w = await currentWorkspace();
  if (test !== "all" && !TEST_NAMES.includes(test)) return no("No such test.");
  if (await busy(w.id)) return no("Another test is still running.");
  if (test === "all") await pool.query("delete from lab_runs where workspace_id = $1", [w.id]);
  await setReceiver(w.id, true);
  for (const name of ["Test store", "Test email"]) await setMode(pool, w.id, name, "ok");
  await startTest(pool, w.id, test === "all" ? TEST_NAMES[0] : test, test === "all");
  return yes("Started.");
}

export async function stopTests(): Promise<Result> {
  await stopTest((await currentWorkspace()).id);
  return yes("Stopped. Everything is switched back on.");
}

export async function sendSamples(kind: SampleKind, count: number): Promise<Result> {
  const w = await currentWorkspace();
  if (!KINDS.includes(kind) || ![1, 10, 100].includes(count)) return no("Pick what to send again.");
  const waiting = await row<{ n: number }>("select count(*) n from sender_events where workspace_id = $1 and sent_at is null", [w.id]);
  if (waiting!.n > 300) return no("Wait until the last ones have been sent.");
  const now = Date.now();
  await transaction(async (db) => {
    const send = await openSend(db, w.id, kind);
    await queue(db, w.id, Array.from({ length: count }, (_, i) => ({ ...sample(kind), at: new Date(now + i * 60) })), { send });
  });
  return yes("");
}

export async function repeatLast(): Promise<Result> {
  const w = await currentWorkspace();
  const last = await row<{ source: SourceName; external_id: string; type: string; raw: string }>(
    "select source, external_id, type, raw from sender_events where workspace_id = $1 and accepted order by id desc limit 1",
    [w.id],
  );
  if (!last) return no("Send something first.");
  await transaction(async (db) => {
    const send = await openSend(db, w.id, "mixed", true);
    await queue(db, w.id, [{ source: last.source, externalId: last.external_id, type: last.type, raw: last.raw }], { send });
  });
  return yes("Sent the last one again, with the same ID.");
}

export async function switchApp(name: "Test store" | "Test email", mode: Mode): Promise<Result> {
  const w = await currentWorkspace();
  if (!["Test store", "Test email"].includes(name) || !["ok", "slow", "down"].includes(mode)) return no("Pick again.");
  if (await busy(w.id)) return no("A test is using the switches. Stop it first.");
  await setMode(pool, w.id, name, mode);
  if (mode === "ok") return yes(`${name} is back on.`);
  return headsUp(mode === "slow" ? `${name} is slow now. Each answer takes 3 seconds.` : `${name} is off. Send something and watch what happens.`);
}

export async function switchHoldfast(on: boolean): Promise<Result> {
  const w = await currentWorkspace();
  if (await busy(w.id)) return no("A test is using the switches. Stop it first.");
  await setReceiver(w.id, !!on);
  return on ? yes("Holdfast is back on.") : headsUp("Holdfast is off. Nothing you send now can reach it.");
}

export async function clearAllTests(): Promise<Result> {
  await clearTests((await currentWorkspace()).id);
  return yes("Cleared. Only test updates were removed.");
}
