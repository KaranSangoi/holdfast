import { type Db, row, transaction } from "@/lib/db";

export type Mode = "ok" | "slow" | "down";

export const setMode = (db: Db, workspaceId: string, name: string, mode: Mode) =>
  db.query("update apps set test_mode = $3 where workspace_id = $1 and name = $2 and test_mode is not null", [workspaceId, name, mode]);

/** The switch that turns our own front door off. While it's off, senders get an error and we save nothing. */
export async function setReceiver(workspaceId: string, on: boolean, downSince = new Date()) {
  await transaction(async (db) => {
    const changed = await row("update workspaces set receiver_on = $2, compare_at = case when $2 then now() else null end where id = $1 and receiver_on <> $2 returning id", [workspaceId, on], db);
    if (!changed) return;
    if (on) await db.query("update outages set ended_at = now() where workspace_id = $1 and app_id is null and ended_at is null", [workspaceId]);
    else await db.query("insert into outages (workspace_id, started_at) values ($1, $2)", [workspaceId, downSince]);
  });
}

/** Removes everything the test sender made. Real updates from connected accounts stay. */
export async function clearTests(workspaceId: string) {
  await transaction(async (db) => {
    await db.query("update lab_runs set finished_at = now() where workspace_id = $1 and finished_at is null", [workspaceId]);
    await db.query("delete from events e using sender_events s where e.workspace_id = $1 and s.workspace_id = $1 and s.source = e.source and s.external_id = e.external_id", [workspaceId]);
    await db.query("delete from sender_events where workspace_id = $1", [workspaceId]);
    await db.query("delete from lab_sends where workspace_id = $1", [workspaceId]);
    await db.query("delete from test_orders t using apps a where a.id = t.app_id and a.workspace_id = $1", [workspaceId]);
    await db.query("delete from outages o where workspace_id = $1 and not exists (select 1 from events e where e.outage_id = o.id) and not exists (select 1 from deliveries d where d.outage_id = o.id)", [workspaceId]);
    await db.query("update apps set test_mode = 'ok', state = 'ok', catching_up = false, failures = 0, failing_since = null, last_problem = null, next_check_at = null where workspace_id = $1 and test_mode is not null", [workspaceId]);
    await db.query("update workspaces set receiver_on = true, compare_at = null, lab_since = now() where id = $1", [workspaceId]);
    await db.query("delete from messages where workspace_id = $1", [workspaceId]);
    await db.query("delete from lab_runs where workspace_id = $1", [workspaceId]);
  });
}
