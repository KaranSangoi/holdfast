import { type Db, row, rows, transaction } from "@/lib/db";
import { money } from "@/lib/money";
import { fullAddress, type Reply, send } from "@/lib/safe-http";
import { signForApp } from "@/lib/signatures";
import { refreshStatus } from "@/lib/status";
import { appIsBack, noteFailure } from "./outages";

const TIMEOUT_MS = 10_000;
const LEASE_SECONDS = 45; // longer than a double check plus a send can ever take
const AT_ONCE = 5;
const AT_ONCE_CATCHING_UP = 3; // go gently on an app that has only just come back
const WAITS = [2, 10, 30, 60, 300, 900, 3600]; // seconds between tries
const REFUSED_WAITS = [5, 30];

export type Slip = {
  id: string;
  workspace_id: string;
  event_id: string;
  app_id: string;
  tries: number;
  kept: boolean;
  sure: boolean;
  last_result: string | null;
  external_id: string;
  source: string;
  type: string;
  kind: string;
  raw: string;
  order_no: string | null;
  email: string | null;
  amount: number | null;
  currency: string | null;
  sent_at: Date;
  missed_at: Date | null;
  url: string;
  secret: string;
  lookup_url: string | null;
  makes_orders: boolean;
  skips_repeats: boolean;
  app_name: string;
};

const SLIP = `
  update deliveries d set status = 'sending', lease_until = now() + interval '${LEASE_SECONDS} seconds'
  from picked p, events e, apps a
  where d.id = p.id and e.id = d.event_id and a.id = d.app_id
  returning d.id, d.workspace_id, d.event_id, d.app_id, d.tries, d.kept, d.sure, d.last_result,
    e.external_id, e.source, e.type, e.kind, e.raw, e.order_no, e.email, e.amount, e.currency, e.sent_at, e.missed_at,
    a.url, a.secret, a.lookup_url, a.makes_orders, a.skips_repeats, a.name as app_name`;

/**
 * Takes slips for every app that's up, a few per app. Because each app has its own allowance,
 * a slow or broken one can't use up the room meant for the others.
 */
export const claimSlips = () =>
  rows<Slip>(`
    with picked as materialized (
      select d.id from apps a
      cross join lateral (
        select x.id from deliveries x
        where x.app_id = a.id and x.status = 'waiting' and x.next_at <= now()
        order by x.priority, x.created_at
        limit greatest(0, (case when a.catching_up then ${AT_ONCE_CATCHING_UP} else ${AT_ONCE} end)
          - (select count(*) from deliveries s where s.app_id = a.id and s.status = 'sending'))
        for update of x skip locked
      ) d
      where a.state = 'ok'
    ) ${SLIP}`);

/** One slip for an app that's down. The least-tried goes first, so one bad event can't keep an app marked as down. */
export const claimOneFor = (appId: string) =>
  row<Slip>(
    `with picked as materialized (
      select x.id from deliveries x where x.app_id = $1 and x.status = 'waiting'
      order by x.tries, x.priority, x.created_at limit 1 for update skip locked
    ) ${SLIP}`,
    [appId],
  );

/** If a worker stopped half way through a send, nobody knows how it ended. So it's treated as "no answer". */
export async function freeStuckSlips() {
  const stuck = await rows<{ id: string }>(
    `update deliveries set status = 'waiting', lease_until = null, next_at = now(), last_result = 'unclear'
     where status = 'sending' and lease_until < now() returning id`,
  );
  return stuck.length;
}

type Outcome =
  | { result: "ok" | "skipped"; reply?: Reply; note?: string }
  | { result: "down" | "unclear" | "refused"; reply: Reply; why: string }
  | { result: "hold"; for: "paid_twice" | "typed_by_hand" | "unclear"; note: string; reply?: Reply };

/** Sends one slip and writes down what came back. Returns true if the app showed it's alive. */
export async function deliver(slip: Slip): Promise<boolean> {
  const outcome = await attempt(slip);
  await record(slip, outcome);
  if (outcome.result === "down" || outcome.result === "unclear") {
    await noteFailure(slip.app_id, outcome.why);
    return false;
  }
  const answered = outcome.reply?.kind === "answered";
  if (answered) await appIsBack(slip.app_id);
  return answered;
}

async function attempt(slip: Slip): Promise<Outcome> {
  const late = slip.kept || slip.missed_at !== null;
  const mightDouble = slip.makes_orders && slip.kind === "order" && late && !slip.sure;

  if (mightDouble) {
    const twin = await findTwin(slip);
    if (twin) return { result: "hold", for: "paid_twice", note: twin };
  }
  if (slip.last_result === "unclear" && !slip.lookup_url && !slip.skips_repeats && slip.kind === "order" && !slip.sure)
    return { result: "hold", for: "unclear", note: `${slip.app_name} stopped answering part way through, so this order may or may not be in it.` };

  if (slip.lookup_url && (mightDouble || slip.last_result === "unclear")) {
    const found = await askAboutOrder(slip);
    if (found) return found;
  }

  const time = Math.floor(Date.now() / 1000);
  const reply = await send(slip.url, {
    method: "POST",
    timeoutMs: TIMEOUT_MS,
    body: slip.raw,
    headers: {
      "content-type": "application/json",
      "holdfast-id": slip.external_id,
      "holdfast-source": slip.source,
      "holdfast-type": slip.type,
      "holdfast-signature": signForApp(slip.secret, time, slip.raw),
    },
  });
  return readReply(reply);
}

export function readReply(reply: Reply): Outcome {
  if (reply.kind === "no-answer") return { result: "unclear", reply, why: reply.why };
  if (reply.kind === "never-reached") return { result: "down", reply, why: reply.why };
  const { status } = reply;
  if (status >= 200 && status < 300) return { result: "ok", reply };
  if (status >= 500 || status === 429 || status === 408) return { result: "down", reply, why: `It answered with error ${status}` };
  if (status === 401 || status === 403) return { result: "down", reply, why: `It won’t let us in (${status})` };
  if (status === 404 || status === 410) return { result: "down", reply, why: `Nothing at that address (${status})` };
  if (status >= 300 && status < 400) return { result: "down", reply, why: `It pointed us to another address (${status})` };
  return { result: "refused", reply, why: `It said no to this one (${status})` };
}

/** Same customer, same amount, within 15 minutes: people pay twice when a page hangs. The earlier one goes through. */
async function findTwin(slip: Slip) {
  if (!slip.email || slip.amount === null) return undefined;
  const twin = await row<{ order_no: string | null; sent_at: Date }>(
    `select e.order_no, e.sent_at from events e
     join deliveries d on d.event_id = e.id and d.app_id = $2 and d.status <> 'closed'
     where e.workspace_id = $1 and e.kind = 'order' and e.email = $3 and e.amount = $4 and e.id <> $5
       and (e.sent_at, e.id) < ($6, $5) and e.sent_at > $6::timestamptz - interval '15 minutes'
     order by e.sent_at desc limit 1`,
    [slip.workspace_id, slip.app_id, slip.email, slip.amount, slip.event_id, slip.sent_at],
  );
  if (!twin) return undefined;
  const minutes = Math.round((slip.sent_at.getTime() - twin.sent_at.getTime()) / 60_000);
  return `The same customer paid the same ${money(slip.amount, slip.currency ?? undefined)} for ${twin.order_no ?? "another order"} ${minutes < 1 ? "moments" : minutes === 1 ? "1 minute" : `${minutes} minutes`} earlier.`;
}

/** Asks the app "do you already have this order?" Undefined means no, so go ahead and send. */
async function askAboutOrder(slip: Slip): Promise<Outcome | undefined> {
  const url = new URL(fullAddress(slip.lookup_url!));
  url.searchParams.set("id", slip.external_id);
  if (slip.order_no) url.searchParams.set("order", slip.order_no);
  if (slip.email) url.searchParams.set("email", slip.email);
  if (slip.amount !== null) url.searchParams.set("amount", String(slip.amount));
  const signature = signForApp(slip.secret, Math.floor(Date.now() / 1000), url.search);
  const reply = await send(url.toString(), { method: "GET", timeoutMs: TIMEOUT_MS, headers: { "holdfast-signature": signature } });

  if (reply.kind !== "answered") return { result: slip.last_result === "unclear" ? "unclear" : "down", reply, why: reply.why };
  if (reply.status >= 500 || reply.status === 429) return { result: slip.last_result === "unclear" ? "unclear" : "down", reply, why: `It answered with error ${reply.status}` };
  let answer: { match?: string; order?: string; note?: string } = {};
  try {
    answer = JSON.parse(reply.body) ?? {};
  } catch {
    // Handled below: an answer we can't read is the same as no answer.
  }
  if (answer.match === "exact") return { result: "skipped", reply, note: `${slip.app_name} already had this one, so we didn’t send it again.` };
  if (answer.match === "none") return undefined;
  if (answer.match === "similar" && !slip.sure)
    return { result: "hold", for: "typed_by_hand", reply, note: `${slip.app_name} has ${answer.order ? `order ${answer.order}` : "an order"} for the same customer and amount, ${answer.note ?? "but without this payment’s ID"}.` };
  if (answer.match === "similar" || slip.skips_repeats || slip.kind !== "order" || slip.sure) return undefined;
  return { result: "hold", for: "unclear", reply, note: `We asked ${slip.app_name} whether it has this order and couldn’t read its answer.` };
}

async function record(slip: Slip, outcome: Outcome) {
  const { reply } = outcome;
  await transaction(async (db) => {
    // The slip may have been closed or freed while we were waiting for an answer. Then only the history is written.
    const mine = await row("select 1 from deliveries where id = $1 and status = 'sending' for update", [slip.id], db);
    if (reply)
      await db.query("insert into attempts (delivery_id, ms, result, status_code, reply) values ($1, $2, $3, $4, $5)", [
        slip.id,
        reply.ms,
        outcome.result === "hold" ? "skipped" : outcome.result,
        reply.kind === "answered" ? reply.status : null,
        reply.kind === "answered" ? reply.body : reply.why,
      ]);
    if (!mine) return;

    if ("why" in outcome) await waitOrHold(db, slip, outcome);
    else if (outcome.result === "hold") await hold(db, slip.id, outcome.for, outcome.note);
    else
      await db.query("update deliveries set status = 'arrived', arrived_at = now(), lease_until = null, last_result = $2, note = $3 where id = $1", [slip.id, outcome.result, outcome.note]);
    await refreshStatus(db, [slip.event_id]);
  });
}

async function waitOrHold(db: Db, slip: Slip, outcome: { result: "down" | "unclear" | "refused"; why: string }) {
  // While an app is down, tries don't count against the event. It isn't the event's fault.
  const app = await row<{ state: string; quick: number | null }>("select state, case when test_mode is not null then check_seconds end quick from apps where id = $1", [slip.app_id], db);
  const waits = outcome.result === "refused" ? REFUSED_WAITS : WAITS;
  // Test apps are tried more often, so nobody has to sit and wait in front of the test page.
  const wait = Math.min(waits[Math.min(slip.tries, waits.length - 1)]!, app?.quick ?? Infinity);
  if (app?.state === "ok" && slip.tries >= waits.length) {
    const tried = `We tried ${slip.tries + 1} times.`;
    return outcome.result === "refused"
      ? hold(db, slip.id, "refused", `${slip.app_name} is working, but it said no to this one. ${tried}`)
      : hold(db, slip.id, "gave_up", `${slip.app_name} takes other updates, but fails on this one. ${tried}`);
  }
  await db.query(
    `update deliveries set status = 'waiting', lease_until = null, tries = tries + 1, last_result = $2,
       next_at = now() + make_interval(secs => $3 * (0.8 + random() * 0.4)) where id = $1`,
    [slip.id, outcome.result, wait],
  );
}

async function hold(db: Db, id: string, reason: string, note: string) {
  await db.query("update deliveries set status = 'held', lease_until = null, held_for = $2, note = $3 where id = $1", [id, reason, note]);
  await db.query("insert into attempts (delivery_id, ms, result, reply) values ($1, 0, 'held', $2)", [id, note]);
}
