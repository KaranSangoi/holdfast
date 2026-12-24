import { describe, expect, test } from "vitest";
import { sample } from "@/lab/samples";
import { readMessage } from "@/lib/read-message";
import { problemWithUrl } from "@/lib/safe-http";
import { isGenuine, signAs } from "@/lib/signatures";
import type { SourceName } from "@/lib/sources";

const headers = (s: ReturnType<typeof sample>, secret = "k") => new Headers(signAs(s.source, s.externalId, s.type, s.raw, secret));

describe("signatures", () => {
  test.each(["order", "stock", "code"] as const)("%s: the right one passes, a changed body doesn't", (kind) => {
    const s = sample(kind);
    expect(isGenuine(s.source, headers(s), s.raw, "k")).toBe(true);
    expect(isGenuine(s.source, headers(s), `${s.raw} `, "k")).toBe(false);
    expect(isGenuine(s.source, headers(s), s.raw, "other")).toBe(false);
    expect(isGenuine(s.source, new Headers(), s.raw, "k")).toBe(false);
  });
  test("an old Stripe signature is refused", () => {
    const s = sample("order");
    expect(isGenuine("stripe", headers(s), s.raw, "k", Date.now() + 6 * 60_000)).toBe(false);
  });
});

describe("reading messages", () => {
  test("a paid order in plain words", () => {
    const s = sample("order");
    const m = readMessage("stripe", headers(s), s.raw)!;
    expect(m).toMatchObject({ kind: "order", externalId: s.externalId, amount: s.amount, customer: s.customer, currency: "INR" });
    expect(m.subtitle).toMatch(/^Paid order #\d{5}$/);
    expect(m.details.map((d) => d[0])).toEqual(["Customer", "Email", "Order", "Items", "Paid", "Send to"]);
  });
  test.each<[SourceName, Record<string, string>, string]>([
    ["stripe", {}, '{"id":"evt_1","type":"radar.early_fraud_warning.created"}'],
    ["stripe", {}, '{"id":"evt_1","type":"payment_intent.succeeded","data":null,"created":"soon"}'],
    ["shopify", { "x-shopify-webhook-id": "1", "x-shopify-topic": "themes/publish" }, "{}"],
    ["github", { "x-github-delivery": "1", "x-github-event": "ping" }, '{"zen":"hi","repository":7}'],
  ])("a kind we don't know is still kept (%s)", (source, h, body) => {
    const m = readMessage(source, new Headers(h), body)!;
    expect(m.title).toBeTruthy();
    expect(Number.isNaN(m.sentAt.getTime())).toBe(false);
  });
  test("no ID or not JSON can't be kept", () => {
    expect(readMessage("stripe", new Headers(), "{}")).toBeUndefined();
    expect(readMessage("stripe", new Headers(), "hello")).toBeUndefined();
  });
});

test.each(["http://example.com", "https://localhost/x", "https://127.0.0.1", "https://10.0.0.8", "https://169.254.169.254/latest", "https://[::1]/", "https://[::ffff:10.0.0.1]/", "ftp://a.com", "nonsense"])("we won't call %s", (url) => {
  expect(problemWithUrl(url)).toBeTruthy();
});
test("an ordinary address is fine", () => expect(problemWithUrl("https://store.example.com/hooks")).toBeUndefined());
