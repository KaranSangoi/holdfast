import { row } from "@/lib/db";
import { isFromHoldfast } from "@/lib/signatures";

const SLOW_MS = 3_000;
type TestApp = { id: string; name: string; secret: string; test_mode: "ok" | "slow" | "down" };

/** Stands in for a real store or email app. It checks signatures and remembers what it got. */
async function open(params: Promise<{ id: string }>): Promise<TestApp | Response> {
  const { id } = await params;
  const app = /^[0-9a-f-]{36}$/.test(id) ? await row<TestApp>("select id, name, secret, test_mode from apps where id = $1 and test_mode is not null", [id]) : undefined;
  if (!app) return Response.json({ error: "No such test app" }, { status: 404 });
  if (app.test_mode === "down") return Response.json({ error: `${app.name} is down` }, { status: 503 });
  if (app.test_mode === "slow") await new Promise((r) => setTimeout(r, SLOW_MS));
  return app;
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const app = await open(params);
  if (app instanceof Response) return app;
  const body = await request.text();
  if (!isFromHoldfast(request.headers.get("holdfast-signature"), body, app.secret)) return Response.json({ error: "Wrong signature" }, { status: 401 });
  const id = request.headers.get("holdfast-id") ?? "";
  // One row per ID, so a repeat is counted but never becomes a second order.
  const saved = await row<{ times: number }>(
    `insert into test_orders (app_id, external_id, order_no, customer, email, amount)
     select $1, e.external_id, e.order_no, e.customer, e.email, e.amount from events e join apps a on a.id = $1 and a.workspace_id = e.workspace_id
     where e.external_id = $2 limit 1
     on conflict (app_id, external_id) do update set times = test_orders.times + 1 returning times`,
    [app.id, id],
  );
  if (!saved) return Response.json({ error: "Unknown update" }, { status: 422 });
  return Response.json({ ok: true, message: saved.times > 1 ? "Already had it" : app.name === "Test email" ? "Email sent" : "Saved" });
}

/** Answers "do you already have this order?" */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const app = await open(params);
  if (app instanceof Response) return app;
  const { search, searchParams } = new URL(request.url);
  if (!searchParams.has("id")) return Response.json({ ok: true });
  if (!isFromHoldfast(request.headers.get("holdfast-signature"), search, app.secret)) return Response.json({ error: "Wrong signature" }, { status: 401 });
  const exact = await row<{ order_no: string }>("select order_no from test_orders where app_id = $1 and external_id = $2", [app.id, searchParams.get("id")]);
  if (exact) return Response.json({ match: "exact", order: exact.order_no });
  const similar = await row<{ order_no: string }>(
    "select order_no from test_orders where app_id = $1 and external_id is null and email = $2 and amount = $3 order by id desc limit 1",
    [app.id, searchParams.get("email"), Number(searchParams.get("amount")) || 0],
  );
  if (similar) return Response.json({ match: "similar", order: similar.order_no, note: "typed in by hand while it was down" });
  return Response.json({ match: "none" });
}
