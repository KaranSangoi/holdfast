import type { NextRequest } from "next/server";
import { currentWorkspace } from "@/lib/current";
import { readReport } from "@/lib/report";

export async function GET(request: NextRequest) {
  const outage = request.nextUrl.searchParams.get("outage") ?? "";
  const facts = /^[0-9a-f-]{36}$/.test(outage) ? await readReport((await currentWorkspace()).id, outage) : null;
  return facts ? Response.json(facts) : new Response("No such outage", { status: 404 });
}
