import type { NextRequest } from "next/server";
import { currentWorkspace } from "@/lib/current";
import { LAB_SHOWS, readLab } from "@/lib/lab-view";

export async function GET(request: NextRequest) {
  const p = request.nextUrl.searchParams;
  const show = LAB_SHOWS.find((s) => s === p.get("show")) ?? "all";
  const limit = Math.min(Math.max(Number(p.get("limit")) || 20, 20), 200);
  return Response.json(await readLab(await currentWorkspace(), { show, limit }));
}
