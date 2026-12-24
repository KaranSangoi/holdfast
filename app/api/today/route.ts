import type { NextRequest } from "next/server";
import { currentWorkspace } from "@/lib/current";
import { readNews } from "@/lib/news";
import { SOURCES, type SourceName } from "@/lib/sources";
import { DAYS, type Days, listEvents, readEvent, readToday, type Status, type Tab, TABS } from "@/lib/view";

const one = <T extends string>(value: string | null, allowed: readonly T[]) => (allowed.includes(value as T) ? (value as T) : undefined);
const STATUSES: Status[] = ["needs", "missed", "kept", "moving", "recovered", "ok", "closed"];

/** What the open page asks for every couple of seconds. */
export async function GET(request: NextRequest) {
  const p = request.nextUrl.searchParams;
  const workspace = await currentWorkspace();
  const source = one<SourceName>(p.get("source"), SOURCES);
  const q = p.get("q") ?? undefined;
  const news = await readNews(workspace.id);
  const event = p.get("event") ? await readEvent(workspace.id, p.get("event")!) : null;
  if (p.get("all") !== null) {
    const status = one<Status>(p.get("status"), STATUSES);
    const limit = Math.min(Math.max(Number(p.get("limit")) || 50, 50), 1_000);
    const found = await listEvents(workspace.id, { statuses: status ? [status] : STATUSES, source, q, limit: limit + 1 });
    return Response.json({ rows: found.slice(0, limit), more: found.length > limit, event, news });
  }
  const days = p.get("days") === null ? undefined : DAYS.find((d) => d === Number(p.get("days"))) as Days | undefined;
  const outage = /^[0-9a-f-]{36}$/.test(p.get("outage") ?? "") ? p.get("outage")! : undefined;
  return Response.json({ today: await readToday(workspace, { tab: one<Tab>(p.get("tab"), TABS), source, q, days, outage }), event, news });
}
