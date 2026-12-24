import { row } from "@/lib/db";

export const dynamic = "force-dynamic";

/** Good only when the database answers too, because without it nothing can be saved. */
export async function GET() {
  try {
    await row("select 1");
    return new Response("OK");
  } catch {
    return new Response("The database isn’t answering", { status: 503 });
  }
}
