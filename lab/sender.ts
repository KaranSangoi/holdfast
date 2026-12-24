import { type Db, pool, row, rows } from "@/lib/db";
import { signAs } from "@/lib/signatures";
import type { SourceName } from "@/lib/sources";
import type { Sample } from "./samples";

export type ToSend = Sample & { at?: Date };

/** Puts updates on the test sender's own list. The worker sends each one when its time comes. */
export async function queue(db: Db, workspaceId: string, items: ToSend[], from: { run?: number; send?: number } = {}) {
  await db.query(
    `insert into sender_events (workspace_id, source, external_id, type, raw, run_id, send_id, send_at)
     select $1, * from unnest($2::text[], $3::text[], $4::text[], $5::text[], $6::bigint[], $7::bigint[], $8::timestamptz[])`,
    [workspaceId, items.map((i) => i.source), items.map((i) => i.externalId), items.map((i) => i.type), items.map((i) => i.raw), items.map(() => from.run ?? null), items.map(() => from.send ?? null), items.map((i) => i.at ?? new Date())],
  );
}

/**
 * What you send while earlier ones are still on their way, or kept safe, joins them.
 * So after an outage the screen talks about everything you sent during it, not only the last press.
 */
export async function openSend(db: Db, workspaceId: string, kind: string, again = false) {
  const pending = await row<{ id: number }>(
    `update lab_sends set kind = case when $3 or kind = $2 then kind else 'mixed' end
     where id = (select id from lab_sends where workspace_id = $1 order by id desc limit 1) and not again
       and not exists (select 1 from lab_runs r where r.workspace_id = $1 and r.started_at > lab_sends.at)
       and exists (select 1 from sender_events s left join events e on e.workspace_id = $1 and e.source = s.source and e.external_id = s.external_id
         where s.send_id = lab_sends.id and (e.id is null or exists (select 1 from deliveries d where d.event_id = e.id and d.status in ('waiting', 'sending'))))
     returning id`,
    [workspaceId, kind, again],
    db,
  );
  return (pending ?? (await row<{ id: number }>("insert into lab_sends (workspace_id, kind, again) values ($1, $2, $3) returning id", [workspaceId, kind, again], db)))!.id;
}

type Due = { id: number; workspace_id: string; source: SourceName; external_id: string; type: string; raw: string; secret: string };

export const claimDue = (limit: number) =>
  rows<Due>(
    `with picked as materialized (select id from sender_events where sent_at is null and send_at <= now() order by send_at, id limit $1 for update skip locked)
     update sender_events s set sent_at = now() from picked p, sources k
     where s.id = p.id and k.workspace_id = s.workspace_id and k.name = s.source
     returning s.id, s.workspace_id, s.source, s.external_id, s.type, s.raw, k.secret`,
    [limit],
  );

/**
 * A real signed request to the real front door, the same as Stripe would make.
 * It never tries twice. Real senders do, but this way the tests show the worst case.
 */
export async function sendDue(e: Due) {
  let accepted = false;
  try {
    const reply = await fetch(new URL(`/in/${e.workspace_id}/${e.source}`, process.env.APP_URL), {
      method: "POST",
      headers: { "content-type": "application/json", ...signAs(e.source, e.external_id, e.type, e.raw, e.secret) },
      body: e.raw,
      signal: AbortSignal.timeout(15_000),
    });
    accepted = reply.ok;
  } catch {
    // Not reached. The list keeps it, and comparing will find it.
  }
  await pool.query("update sender_events set accepted = $2 where id = $1", [e.id, accepted]);
}
