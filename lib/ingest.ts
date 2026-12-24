import { type Db, row, transaction } from "./db";
import { readMessage } from "./read-message";
import { isGenuine } from "./signatures";
import type { SourceName } from "./sources";
import { makeDeliveries, refreshStatus } from "./status";

export type Received = "saved" | "repeat" | "unreadable" | "wrong-signature" | "unknown" | "switched-off";

/**
 * The front desk. The rule: never say OK unless it's saved.
 * The event and one delivery slip per app are written together, so there can't be one without the other.
 */
export async function receive(workspaceId: string, source: SourceName, headers: Headers, body: string): Promise<Received> {
  const desk = await row<{ secret: string; receiver_on: boolean }>(
    "select s.secret, w.receiver_on from sources s join workspaces w on w.id = s.workspace_id where s.workspace_id = $1 and s.name = $2",
    [workspaceId, source],
  );
  if (!desk) return "unknown";
  if (!desk.receiver_on) return "switched-off";
  if (!isGenuine(source, headers, body, desk.secret)) {
    await row("update sources set rejected = rejected + 1, rejected_at = now() where workspace_id = $1 and name = $2", [workspaceId, source]);
    return "wrong-signature";
  }
  return transaction((db) => save(db, workspaceId, source, headers, body));
}

async function save(db: Db, workspaceId: string, source: SourceName, headers: Headers, body: string): Promise<Received> {
  const message = readMessage(source, headers, body);
  if (!message) return "unreadable";

  const saved = await insertEvent(db, workspaceId, source, message, body, { receivedNow: true });
  if (saved) {
    await makeDeliveries(db, [saved]);
    await refreshStatus(db, [saved]);
    return "saved";
  }

  // We already know this ID. Usually it's a plain repeat. But if we only knew it as
  // missing, the sender has just tried again by itself, and it counts as arriving now.
  const late = await row<{ id: string }>(
    "update events set received_at = now() where workspace_id = $1 and source = $2 and external_id = $3 and received_at is null returning id",
    [workspaceId, source, message.externalId],
    db,
  );
  if (late) {
    await makeDeliveries(db, [late.id]);
    await refreshStatus(db, [late.id]);
    return "saved";
  }
  await db.query("update events set repeats = repeats + 1 where workspace_id = $1 and source = $2 and external_id = $3", [workspaceId, source, message.externalId]);
  return "repeat";
}

/** Returns the new event's ID, or undefined when we already had it. */
export async function insertEvent(
  db: Db,
  workspaceId: string,
  source: SourceName,
  m: NonNullable<ReturnType<typeof readMessage>>,
  raw: string,
  how: { receivedNow: true } | { receivedNow: false; outageId: string | null },
): Promise<string | undefined> {
  const saved = await row<{ id: string }>(
    `insert into events (workspace_id, source, external_id, type, kind, title, subtitle, order_no, customer, email, amount, currency, details, raw, sent_at, received_at, missed_at, outage_id, status)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19)
     on conflict (workspace_id, source, external_id) do nothing
     returning id`,
    [
      workspaceId, source, m.externalId, m.type, m.kind, m.title, m.subtitle, m.orderNo, m.customer, m.email, m.amount, m.currency,
      JSON.stringify(m.details), raw, m.sentAt, how.receivedNow ? new Date() : null, how.receivedNow ? null : new Date(),
      how.receivedNow ? null : how.outageId, how.receivedNow ? "moving" : "missed",
    ],
    db,
  );
  return saved?.id;
}
