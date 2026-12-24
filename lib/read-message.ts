import { money } from "./money";
import type { SourceName } from "./sources";

export type Kind = "order" | "refund" | "stock" | "address" | "code" | "other";

export type Message = {
  externalId: string;
  type: string;
  kind: Kind;
  title: string;
  subtitle: string;
  orderNo?: string;
  customer?: string;
  email?: string;
  amount?: number;
  currency?: string;
  sentAt: Date;
  details: [label: string, value: string][];
};

type Json = Record<string, unknown>;
const obj = (v: unknown): Json => (v && typeof v === "object" && !Array.isArray(v) ? (v as Json) : {});
const text = (v: unknown) => (typeof v === "string" && v.trim() ? v.replaceAll("\0", "").trim().slice(0, 300) || undefined : typeof v === "number" ? String(v) : undefined);
const int = (v: unknown) => (typeof v === "number" && Number.isSafeInteger(v) && Math.abs(v) <= 2_000_000_000 ? v : undefined);

const address = (v: unknown) => {
  const a = obj(v);
  return [a.line1 ?? a.address1, a.line2 ?? a.address2, a.city, a.state ?? a.province, a.postal_code ?? a.zip].map(text).filter(Boolean).join(", ") || undefined;
};

/** Drops the lines we have nothing for, so the screen never shows an empty label. */
const lines = (...pairs: [string, string | undefined][]) => pairs.filter((p): p is [string, string] => !!p[1]);

const when = (v: unknown) => {
  const date = typeof v === "number" ? new Date(v * 1000) : typeof v === "string" ? new Date(v) : new Date();
  return Number.isNaN(date.getTime()) ? new Date() : date;
};

/**
 * Turns a sender's message into plain words for the screen.
 * A kind we don't know is still kept and sent on. It just gets a plainer title.
 * Returns undefined only when there is no ID, because without one we can't spot repeats.
 */
export function readMessage(source: SourceName, headers: Headers, body: string): Message | undefined {
  let json: Json;
  try {
    json = obj(JSON.parse(body));
  } catch {
    return undefined;
  }
  if (source === "stripe") return readStripe(json);
  if (source === "shopify") return readShopify(headers, json);
  return readGithub(headers, json);
}

function readStripe(json: Json): Message | undefined {
  const externalId = text(json.id);
  if (!externalId) return undefined;
  const type = text(json.type) ?? "unknown";
  const it = obj(obj(json.data).object);
  const meta = obj(it.metadata);
  const billing = obj(it.billing_details);
  const shipping = obj(it.shipping);
  const customer = text(shipping.name) ?? text(billing.name);
  const email = (text(it.receipt_email) ?? text(billing.email))?.toLowerCase();
  const orderNo = text(meta.order);
  const isRefund = type === "charge.refunded";
  const amount = int(isRefund ? (it.amount_refunded ?? it.amount) : (it.amount_received ?? it.amount ?? it.amount_total));
  const currency = /^[a-z]{3}$/i.test(text(it.currency) ?? "") ? text(it.currency)!.toUpperCase() : undefined;
  const paid = amount !== undefined ? money(amount, currency) : undefined;
  const base = { externalId, type, orderNo, customer, email, amount, currency, sentAt: when(json.created) };

  if (type === "payment_intent.succeeded" || type === "checkout.session.completed")
    return {
      ...base,
      kind: "order",
      title: customer ?? email ?? "A customer",
      subtitle: orderNo ? `Paid order ${orderNo}` : "Paid order",
      details: lines(["Customer", customer], ["Email", email], ["Order", orderNo], ["Items", text(meta.items)], ["Paid", paid], ["Send to", address(shipping.address)]),
    };
  if (isRefund)
    return {
      ...base,
      kind: "refund",
      title: customer ?? email ?? "A customer",
      subtitle: orderNo ? `Refund for ${orderNo}` : "Refund",
      details: lines(["Customer", customer], ["Email", email], ["Order", orderNo], ["Refunded", paid]),
    };
  return { ...base, kind: "other", title: type, subtitle: "Stripe update", details: lines(["Type", type], ["Customer", customer], ["Amount", paid]) };
}

function readShopify(headers: Headers, json: Json): Message | undefined {
  const externalId = text(headers.get("x-shopify-webhook-id"));
  if (!externalId) return undefined;
  const type = text(headers.get("x-shopify-topic")) ?? "unknown";
  const base = { externalId, type, sentAt: when(json.updated_at) };
  if (type === "inventory_levels/update") {
    const product = text(json.title) ?? `Item ${text(json.inventory_item_id) ?? "without a number"}`;
    const left = int(json.available);
    return { ...base, kind: "stock", title: product, subtitle: left === undefined ? "Stock changed" : `Stock changed to ${left}`, details: lines(["Product", product], ["Stock now", left?.toString()]) };
  }
  if (type === "orders/updated") {
    const person = obj(json.customer);
    const customer = [person.first_name, person.last_name].map(text).filter(Boolean).join(" ") || undefined;
    const orderNo = text(json.name);
    return {
      ...base,
      kind: "address",
      title: customer ?? orderNo ?? "An order",
      subtitle: orderNo ? `Order ${orderNo} changed` : "Order changed",
      orderNo,
      customer,
      details: lines(["Customer", customer], ["Order", orderNo], ["Send to", address(json.shipping_address)]),
    };
  }
  return { ...base, kind: "other", title: type, subtitle: "Shopify update", details: lines(["Type", type], ["Name", text(json.name) ?? text(json.title)]) };
}

function readGithub(headers: Headers, json: Json): Message | undefined {
  const externalId = text(headers.get("x-github-delivery"));
  if (!externalId) return undefined;
  const type = text(headers.get("x-github-event")) ?? "unknown";
  const project = text(obj(json.repository).name) ?? "A project";
  const commit = obj(json.head_commit);
  const base = { externalId, type, title: project, sentAt: when(commit.timestamp) };
  if (type === "push") {
    const person = text(obj(json.pusher).name);
    return { ...base, kind: "code", subtitle: person ? `Code pushed by ${person}` : "Code pushed", details: lines(["Project", project], ["Pushed by", person], ["Message", text(commit.message)], ["Branch", text(json.ref)?.replace("refs/heads/", "")]) };
  }
  return { ...base, kind: "other", subtitle: `GitHub ${type.replaceAll("_", " ")}`, details: lines(["Project", project], ["Type", type]) };
}
