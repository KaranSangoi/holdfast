import { createHmac, timingSafeEqual } from "node:crypto";

export type SourceName = "stripe" | "shopify" | "github";
export const SOURCES: SourceName[] = ["stripe", "shopify", "github"];
export const SOURCE_LABEL: Record<SourceName, string> = { stripe: "Stripe", shopify: "Shopify", github: "GitHub" };

const hmac = (secret: string, body: string, encoding: "hex" | "base64") =>
  createHmac("sha256", secret).update(body, "utf8").digest(encoding);

function same(a: string, b: string) {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

const FIVE_MINUTES = 5 * 60;

/** Each sender signs its messages in its own way. All three are checked against the exact bytes we got. */
export function isGenuine(source: SourceName, headers: Headers, body: string, secret: string, now = Date.now()) {
  if (source === "stripe") {
    const parts = (headers.get("stripe-signature") ?? "").split(",").map((p) => p.trim().split("="));
    const time = parts.find(([k]) => k === "t")?.[1] ?? "";
    // An old signature means someone copied a real message and is playing it back.
    if (!/^\d+$/.test(time) || Math.abs(now / 1000 - Number(time)) > FIVE_MINUTES) return false;
    const expected = hmac(secret, `${time}.${body}`, "hex");
    return parts.some(([k, v]) => k === "v1" && same(v ?? "", expected));
  }
  if (source === "shopify") return same(headers.get("x-shopify-hmac-sha256") ?? "", hmac(secret, body, "base64"));
  return same(headers.get("x-hub-signature-256") ?? "", `sha256=${hmac(secret, body, "hex")}`);
}

/** Signs a message the way the real sender would. Used by the test sender. */
export function signAs(source: SourceName, id: string, type: string, body: string, secret: string): Record<string, string> {
  if (source === "stripe") {
    const time = Math.floor(Date.now() / 1000);
    return { "stripe-signature": `t=${time},v1=${hmac(secret, `${time}.${body}`, "hex")}` };
  }
  if (source === "shopify")
    return { "x-shopify-hmac-sha256": hmac(secret, body, "base64"), "x-shopify-topic": type, "x-shopify-webhook-id": id };
  return { "x-hub-signature-256": `sha256=${hmac(secret, body, "hex")}`, "x-github-event": type, "x-github-delivery": id };
}

/** Signs what we send on, so an app can tell it really came from Holdfast. */
export const signForApp = (secret: string, time: number, body: string) => `t=${time},v1=${hmac(secret, `${time}.${body}`, "hex")}`;

export function isFromHoldfast(header: string | null, body: string, secret: string) {
  const time = /^t=(\d+),/.exec(header ?? "")?.[1];
  return time !== undefined && same(header ?? "", signForApp(secret, Number(time), body));
}
