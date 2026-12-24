import { type Db, pool, row, rows, transaction } from "@/lib/db";
import { send } from "@/lib/safe-http";
import { refreshStatus } from "@/lib/status";
import { claimOneFor, deliver } from "./deliver";
import { appName, count, tell } from "./messages";

const FAILURES_BEFORE_PAUSE = 3;
const SAME_OUTAGE_SECONDS = 30;
export const RED_AFTER_MINUTES = 15;

/** Three failures in a row and we stop sending, so a struggling app isn't hammered with hundreds of tries. */
export async function noteFailure(appId: string, why: string) {
  await transaction(async (db) => {
    const app = await row<{ workspace_id: string; name: string; state: string; failures: number; failing_since: Date }>(
      `update apps set failures = failures + 1, failing_since = coalesce(failing_since, now()), last_problem = $2
       where id = $1 returning workspace_id, name, state, failures, failing_since`,
      [appId, why],
      db,
    );
    if (!app || app.state === "down" || app.failures < FAILURES_BEFORE_PAUSE) return;

    // Dropping again while still catching up, or moments after, carries on the same outage.
    // Otherwise one bad spell turns into several reports, each with only part of the numbers.
    const again = await row<{ id: string }>(
      `update outages set times = times + 1, down_before = down_before + extract(epoch from ended_at - coalesce(resumed_at, started_at))::int,
         resumed_at = $2, ended_at = null, finished_at = null, reminded_at = null, seen_at = null
       where id = (select id from outages where app_id = $1 order by started_at desc limit 1)
         and ended_at is not null and (finished_at is null or ended_at > now() - interval '${SAME_OUTAGE_SECONDS} seconds') returning id`,
      [appId, app.failing_since],
      db,
    );
    const outage = again ?? (await row<{ id: string }>("insert into outages (workspace_id, app_id, started_at) values ($1, $2, $3) returning id", [app.workspace_id, appId, app.failing_since], db));
    await db.query("update apps set state = 'down', catching_up = false, checks = 0, next_check_at = now() + make_interval(secs => check_seconds) where id = $1", [appId]);
    const kept = await rows<{ event_id: string }>(
      "update deliveries set kept = true, outage_id = $2 where app_id = $1 and status in ('waiting', 'sending') returning event_id",
      [appId, outage!.id],
      db,
    );
    if (kept.length) await refreshStatus(db, kept.map((d) => d.event_id));
    await tell(db, app.workspace_id, "amber", `${app.name} has stopped working${again ? " again" : ""}. We’re keeping its updates safe and will send them when it’s back.`);
  });
}

/** Any real answer counts as being back. What was waiting starts to flow, paid orders first. */
export async function appIsBack(appId: string) {
  const app = await row<{ state: string }>(
    `update apps set failures = 0, failing_since = null where id = $1 and (failures > 0 or state = 'down') returning state`,
    [appId],
  );
  if (app?.state !== "down") return;
  await transaction(async (db) => {
    const turned = await row("update apps set state = 'ok', catching_up = true, next_check_at = null, last_problem = null where id = $1 and state = 'down' returning id", [appId], db);
    if (!turned) return;
    await db.query("update outages set ended_at = now() where app_id = $1 and ended_at is null", [appId]);
    await db.query("update deliveries set next_at = now(), tries = 0 where app_id = $1 and status = 'waiting'", [appId]);
  });
}

/** An event that came in at the very moment an app was marked as down gets its "kept safe" label here. */
export async function labelKept() {
  await transaction(async (db) => {
    const late = await rows<{ event_id: string }>(
      `update deliveries d set kept = true, outage_id = o.id from apps a join outages o on o.app_id = a.id and o.ended_at is null
       where a.state = 'down' and d.app_id = a.id and d.status = 'waiting' and not d.kept returning d.event_id`,
      [],
      db,
    );
    if (late.length) await refreshStatus(db, late.map((d) => d.event_id));
  });
}

/** Tries one waiting event on each app that's down. Real work is the best test of whether it's really back. */
export async function checkDownApps() {
  const due = await rows<{ id: string; url: string }>(
    `update apps set checks = checks + 1, next_check_at = now() + make_interval(secs => check_seconds)
     where state = 'down' and next_check_at <= now() returning id, url`,
  );
  await Promise.all(
    due.map(async (app) => {
      const slip = await claimOneFor(app.id);
      if (slip) return deliver(slip);
      const reply = await send(app.url, { method: "GET", timeoutMs: 10_000 });
      if (reply.kind === "answered" && reply.status < 500) await appIsBack(app.id);
    }),
  );
}

export type Tally = { total: number; back: number; needs: number; closed: number; left: number };

export async function tallyOutage(db: Db, outage: { id: string; app_id: string | null }): Promise<Tally> {
  const sql = outage.app_id
    ? `select count(*) total, count(*) filter (where status = 'arrived') back, count(*) filter (where status = 'held') needs,
         count(*) filter (where status = 'closed') closed, count(*) filter (where status in ('waiting', 'sending')) "left"
       from deliveries where outage_id = $1`
    : `select count(*) total, count(*) filter (where status in ('recovered', 'ok')) back, count(*) filter (where status = 'needs') needs,
         count(*) filter (where status = 'closed') closed, count(*) filter (where status in ('missed', 'moving', 'kept')) "left"
       from events where outage_id = $1`;
  return (await row<Tally>(sql, [outage.id], db))!;
}

/** Closes the book on an outage once nothing is left waiting, and sends one summary instead of one message per event. */
export async function finishOutages() {
  const open = await rows<{ id: string; app_id: string | null; workspace_id: string; compare_at: Date | null }>(
    `select o.id, o.app_id, o.workspace_id, w.compare_at from outages o join workspaces w on w.id = o.workspace_id
     where o.ended_at is not null and o.finished_at is null order by o.started_at limit 100`,
  );
  for (const outage of open) {
    if (!outage.app_id && outage.compare_at) continue; // we haven't looked for missed ones yet
    await transaction(async (db) => {
      const tally = await tallyOutage(db, outage);
      if (tally.left > 0) return;
      const mine = await row("update outages set finished_at = now() where id = $1 and finished_at is null returning id", [outage.id], db);
      if (!mine) return;
      if (outage.app_id) await db.query("update apps set catching_up = false where id = $1", [outage.app_id]);
      const who = outage.app_id ? `${await appName(db, outage.app_id)} is working again.` : "Holdfast was down and is back.";
      const what = tally.total === 0 ? "Nothing was missed." : `${count(tally.back, "update")} recovered.`;
      const you = tally.needs ? ` ${tally.needs === 1 ? "1 needs" : `${tally.needs} need`} you.` : tally.total ? " Nothing for you to do." : "";
      await tell(db, outage.workspace_id, tally.needs ? "red" : "green", `${who} ${what}${you}`);
    });
  }
}

/** One reminder when an app stays down, because by then it isn't a blip. */
export async function remind() {
  const long = await rows<{ workspace_id: string; name: string; waiting: number }>(
    `with late as (
       update outages set reminded_at = now()
       where ended_at is null and app_id is not null and reminded_at is null and coalesce(resumed_at, started_at) < now() - interval '${RED_AFTER_MINUTES} minutes'
       returning id, workspace_id, app_id)
     select l.workspace_id, a.name, (select count(*) from deliveries d where d.outage_id = l.id and d.status in ('waiting', 'sending')) waiting
     from late l join apps a on a.id = l.app_id`,
  );
  for (const o of long)
    await tell(pool, o.workspace_id, "red", `${o.name} has been down for ${RED_AFTER_MINUTES} minutes. ${count(o.waiting, "update")} waiting, none lost. Someone should look at it.`);
}
