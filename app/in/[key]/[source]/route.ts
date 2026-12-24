import { receive, type Received } from "@/lib/ingest";
import { SOURCES, type SourceName } from "@/lib/signatures";

const BIGGEST = 1_000_000; // Stripe, Shopify and GitHub updates are nearly always far smaller

const ANSWERS: Record<Received, [status: number, body: string]> = {
  saved: [200, "Saved"],
  repeat: [200, "Already saved"],
  unreadable: [400, "This isn’t an update we can read"],
  "wrong-signature": [401, "The signature doesn’t match"],
  unknown: [404, "No such address"],
  "switched-off": [503, "Holdfast is switched off for a test"],
};

/**
 * Where Stripe, Shopify and GitHub send their updates.
 * If saving fails for any reason the sender gets an error, never an OK, so it knows to try again.
 */
export async function POST(request: Request, { params }: { params: Promise<{ key: string; source: string }> }) {
  const { key, source } = await params;
  if (!SOURCES.includes(source as SourceName)) return new Response("No such address", { status: 404 });
  if (Number(request.headers.get("content-length") ?? 0) > BIGGEST) return new Response("Too big", { status: 413 });
  const body = await request.text();
  if (body.length > BIGGEST) return new Response("Too big", { status: 413 });
  try {
    const [status, text] = ANSWERS[await receive(key, source as SourceName, request.headers, body)];
    return new Response(text, { status });
  } catch (error) {
    console.error("could not save:", error instanceof Error ? error.message : error);
    return new Response("Not saved. Please send it again.", { status: 503, headers: { "retry-after": "30" } });
  }
}
