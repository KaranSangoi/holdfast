import { type Db, pool, row, rows, transaction } from "@/lib/db";
import { insertEvent } from "@/lib/ingest";
import { readMessage } from "@/lib/read-message";
import type { SourceName } from "@/lib/sources";
import { makeDeliveries, refreshStatus } from "@/lib/status";
import { count, tell } from "./messages";

export type ListedEvent = { source: SourceName; external_id: string; type: string; raw: string };

/**
 * Where "what did you send us?" comes from. Today that's the test sender's own list.
 * Stripe's events list and GitHub's deliveries list would each be another one of these.
 */
export type SenderList = (workspaceId: string) => Promise<ListedEvent[]>;

/** Asks the database for what the sender has and we don't, so it stays quick however long the lists get. */
const testSender: SenderList = (workspaceId) =>
  rows<ListedEvent>(
    `select distinct on (s.source, s.external_id) s.source, s.external_id, s.type, s.raw from sender_events s
     where s.workspace_id = $1 and (s.accepted is not null or s.sent_at < now() - interval '30 seconds')
       and not exists (select 1 from events e where e.workspace_id = s.workspace_id and e.source = s.source and e.external_id = s.external_id)
     order by s.source, s.external_id`,
    [workspaceId],
  );

const headersFor = (e: ListedEvent) =>
  new Headers({ "x-shopify-topic": e.type, "x-shopify-webhook-id": e.external_id, "x-github-event": e.type, "x-github-delivery": e.external_id });

/** Lists what the senders say they sent, finds what we never got, and gets it back or asks first. */
export async function compare(workspaceId: string, sender: SenderList = testSender) {
  const missing = await sender(workspaceId);
  await transaction(async (db) => {
    const workspace = await row<{ ask_after_minutes: number; gap_from: Date | null }>("select ask_after_minutes, gap_from from workspaces where id = $1 for update", [workspaceId], db);
    if (!workspace) return;
    let outage = await row<{ id: string; minutes: number }>(
      `select id, extract(epoch from ended_at - started_at) / 60 as minutes from outages
       where workspace_id = $1 and app_id is null and ended_at is not null and finished_at is null order by started_at desc limit 1`,
      [workspaceId],
      db,
    );
    if (!outage && missing.length && workspace.gap_from)
      outage = await row(
        `insert into outages (workspace_id, started_at, ended_at) values ($1, $2, now()) returning id, extract(epoch from ended_at - started_at) / 60 as minutes`,
        [workspaceId, workspace.gap_from],
        db,
      );

    const found: string[] = [];
    for (const item of missing) {
      const message = readMessage(item.source, headersFor(item), item.raw);
      const id = message && (await insertEvent(db, workspaceId, item.source, message, item.raw, { receivedNow: false, outageId: outage?.id ?? null }));
      if (id) found.push(id);
    }
    await db.query("update workspaces set compare_at = null, gap_from = null, compared_at = now() where id = $1", [workspaceId]);
    if (!found.length) return;

    const minutes = Number(outage?.minutes ?? 0);
    const askFirst = workspace.ask_after_minutes === 0 || minutes > workspace.ask_after_minutes;
    if (askFirst) await tell(db, workspaceId, "red", `Holdfast was down and missed ${count(found.length, "update")}. We found them all. Open Overview to get them back.`);
    else await getBack(db, workspaceId, found);
  });
}

/**
 * Turns missed events into ordinary ones on their way to each app.
 * "received_at is null" lets each one through only once, even if the automatic way and a click happen together.
 */
export async function getBack(db: Db, workspaceId: string, eventIds?: string[]) {
  const taken = await rows<{ id: string }>(
    "update events set received_at = now() where workspace_id = $1 and received_at is null and ($2::uuid[] is null or id = any($2)) returning id",
    [workspaceId, eventIds ?? null],
    db,
  );
  const ids = taken.map((e) => e.id);
  if (ids.length) {
    await makeDeliveries(db, ids);
    await refreshStatus(db, ids);
  }
  return ids.length;
}

export async function compareDue() {
  // Once a day for everyone, and straight after any time Holdfast was down.
  const due = await rows<{ id: string }>(
    `select id from workspaces where receiver_on and (compare_at <= now()
       or (compared_at < now() - interval '1 day' and seen_at > now() - interval '14 days')) limit 20`,
  );
  for (const { id } of due) await compare(id);
}

/** Called when Holdfast could not be reached for a while. Every workspace gets its lists compared. */
export const compareEveryoneSince = (since: Date) => pool.query("update workspaces set compare_at = now(), gap_from = $1 where seen_at > now() - interval '14 days'", [since]);
