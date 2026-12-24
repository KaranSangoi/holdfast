import { type Db, pool, rows } from "@/lib/db";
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
