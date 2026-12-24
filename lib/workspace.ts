import { randomBytes } from "node:crypto";
import { row, transaction } from "./db";
import { SOURCES } from "./sources";

export const COOKIE = "holdfast";
export const newKey = () => randomBytes(12).toString("base64url");
export const isKey = (v: string | undefined | null): v is string => !!v && /^[\w-]{16}$/.test(v);
export const newSecret = () => `whsec_${randomBytes(18).toString("base64url")}`;

export type Workspace = {
  id: string;
  receiver_on: boolean;
  ask_after_minutes: number;
  message_url: string | null;
  compare_at: Date | null;
  compared_at: Date | null;
  lab_since: Date;
};

/** Finds the visitor's workspace, or makes one with two test apps already connected. */
export async function openWorkspace(id: string): Promise<Workspace> {
  const found = await row<Workspace>("update workspaces set seen_at = now() where id = $1 returning *", [id]);
  if (found) return found;
  return transaction(async (db) => {
    const made = await row<Workspace>("insert into workspaces (id) values ($1) on conflict (id) do nothing returning *", [id], db);
    // Two tabs opened at once: the other one got there first.
    if (!made) return (await row<Workspace>("select * from workspaces where id = $1", [id], db))!;
    for (const name of SOURCES) await db.query("insert into sources (workspace_id, name, secret) values ($1, $2, $3)", [id, name, newSecret()]);
    await addTestApp(db, id, "Test store", { makesOrders: true });
    await addTestApp(db, id, "Test email", { makesOrders: false });
    return made;
  });
}

type Runner = Parameters<Parameters<typeof transaction>[0]>[0];

async function addTestApp(db: Runner, workspaceId: string, name: string, { makesOrders }: { makesOrders: boolean }) {
  const id = crypto.randomUUID();
  // No site name in front: the test apps move along when Holdfast gets a new address.
  const url = `/api/test-app/${id}`;
  await db.query(
    `insert into apps (id, workspace_id, name, url, secret, lookup_url, makes_orders, skips_repeats, test_mode, check_seconds, created_at)
     values ($1, $2, $3, $4, $5, $6, $7, true, 'ok', 2, clock_timestamp())`,
    [id, workspaceId, name, url, newSecret(), makesOrders ? url : null, makesOrders],
  );
}
