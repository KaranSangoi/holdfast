import http from "node:http";
import type { AddressInfo } from "node:net";
import { POST as frontDoor } from "@/app/in/[key]/[source]/route";
import { migrate } from "@/db/migrate";
import { compare, compareDue } from "@/engine/compare";
import { claimSlips, deliver, freeStuckSlips } from "@/engine/deliver";
import { checkDownApps, finishOutages, labelKept } from "@/engine/outages";
import type { Sample } from "@/lab/samples";
import { pool, row, rows } from "@/lib/db";
import { signAs } from "@/lib/signatures";
import type { SourceName } from "@/lib/sources";
import { newKey, openWorkspace } from "@/lib/workspace";

export { compare };

/** A pretend app on this machine that we can break in any way we like. */
export class FakeApp {
  got: { id: string; body: string }[] = [];
  /** What to answer. "hang" never answers, "drop" cuts the connection after reading everything. */
  answer: (id: string, nth: number) => number | "hang" | "drop" = () => 200;
  lookup: (params: URLSearchParams) => unknown = () => ({ match: "none" });
  seen = 0;
}

const apps = new Map<string, FakeApp>();
const server = http.createServer((request, response) => {
  const url = new URL(request.url!, "http://x");
  const app = apps.get(url.pathname);
  if (!app) return void response.writeHead(404).end();
  const chunks: Buffer[] = [];
  request.on("data", (c) => chunks.push(c));
  request.on("end", () => {
    const id = String(request.headers["holdfast-id"] ?? url.searchParams.get("id") ?? "");
    const answer = app.answer(id, ++app.seen);
    if (answer === "drop") return void request.socket.destroy();
    if (answer === "hang") return;
    if (request.method === "GET") return void response.writeHead(answer).end(JSON.stringify(app.lookup(url.searchParams)));
    if (answer < 300) app.got.push({ id, body: Buffer.concat(chunks).toString() });
    response.writeHead(answer).end(JSON.stringify({ status: answer }));
  });
});

export async function setUp() {
  // These tests empty the database, so they only run on one that's clearly for tests.
  if (!/test/.test(new URL(process.env.DATABASE_URL!).pathname)) throw new Error("The test database needs “test” in its name.");
  await migrate();
  await new Promise<void>((done) => server.listen(4555, "127.0.0.1", done));
  if ((server.address() as AddressInfo).port !== 4555) throw new Error("port");
}
export async function tearDown() {
  server.closeAllConnections();
  await new Promise((done) => server.close(done));
  await pool.end();
}

type AppOptions = { lookup?: boolean; makesOrders?: boolean; skipsRepeats?: boolean };

export async function space(...names: (string | [string, AppOptions])[]) {
  // Only the space being tested should have work waiting.
  await pool.query("truncate workspaces cascade");
  apps.clear();
  const id = newKey();
  await openWorkspace(id);
  await pool.query("delete from apps where workspace_id = $1", [id]);
  const made: Record<string, FakeApp & { appId: string }> = {};
  for (const entry of names) {
    const [name, options] = typeof entry === "string" ? [entry, {}] : entry;
    const path = `/${name}`;
    const app = Object.assign(new FakeApp(), { appId: "" });
    const url = `http://127.0.0.1:4555${path}`;
    app.appId = (await row<{ id: string }>(
      `insert into apps (workspace_id, name, url, secret, lookup_url, makes_orders, skips_repeats, check_seconds) values ($1, $2, $3, 's', $4, $5, $6, 0) returning id`,
      [id, name, url, options.lookup ? url : null, options.makesOrders ?? false, options.skipsRepeats ?? false],
    ))!.id;
    apps.set(path, app);
    made[name] = app;
  }
  return { id, apps: made };
}

/** Knocks on the real front door route with a real signature. */
export async function arrive(workspaceId: string, s: Sample, secret?: string) {
  const key = secret ?? (await row<{ secret: string }>("select secret from sources where workspace_id = $1 and name = $2", [workspaceId, s.source]))!.secret;
  const request = new Request("http://x/in", { method: "POST", body: s.raw, headers: signAs(s.source as SourceName, s.externalId, s.type, s.raw, key) });
  return frontDoor(request, { params: Promise.resolve({ key: workspaceId, source: s.source }) });
}

/** One turn of the worker, with waiting times skipped so tests don't have to sit through them. */
export async function turn() {
  await pool.query("update deliveries set next_at = now() where status = 'waiting'");
  await freeStuckSlips();
  await labelKept();
  await Promise.all((await claimSlips()).map(deliver));
  await checkDownApps();
  await compareDue();
  await finishOutages();
}

export async function turnUntil(done: () => Promise<boolean> | boolean, limit = 200) {
  for (let i = 0; i < limit; i++) {
    if (await done()) return;
    await turn();
  }
  throw new Error("never got there");
}

export const statuses = async (workspaceId: string) =>
  Object.fromEntries((await rows<{ status: string; n: number }>("select status, count(*) n from events where workspace_id = $1 group by 1", [workspaceId])).map((r) => [r.status, r.n]));
export const slip = (externalId: string, appId: string) =>
  row<{ id: string; status: string; held_for: string | null; note: string | null }>(
    "select d.id, d.status, d.held_for, d.note from deliveries d join events e on e.id = d.event_id where e.external_id = $1 and d.app_id = $2",
    [externalId, appId],
  );
export const messages = async (workspaceId: string) => (await rows<{ body: string }>("select body from messages where workspace_id = $1 order by id", [workspaceId])).map((m) => m.body);
