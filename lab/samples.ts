import { randomBytes, randomInt } from "node:crypto";
import type { Kind } from "@/lib/read-message";
import type { SourceName } from "@/lib/sources";

export type Sample = { source: SourceName; externalId: string; type: string; raw: string; email?: string; amount?: number; customer?: string };
export type SampleKind = Exclude<Kind, "other"> | "mixed";

const FIRST = ["Meera", "Aarav", "Fatima", "Rohan", "Ananya", "Joseph", "Simran", "Priyanka", "Imran", "Kavya", "Nikhil", "Sana", "Tom", "Lakshmi", "Harpreet", "Ishita"];
const LAST = ["Nair", "Shah", "Khan", "Kulkarni", "Iyer", "D’Souza", "Kaur", "Das", "Qureshi", "Reddy", "Bansal", "Menon", "Fernandes", "Venkataraman", "Raghunathan-Subramaniam", "Sen"];
const HOMES = [
  ["14 Hill Road, Bandra West", "Mumbai", "Maharashtra", "400050"],
  ["8 CG Road, Navrangpura", "Ahmedabad", "Gujarat", "380009"],
  ["22 Banjara Hills, Road No. 3", "Hyderabad", "Telangana", "500034"],
  ["5 Prabhat Road", "Pune", "Maharashtra", "411004"],
  ["31 Cathedral Road, Gopalapuram", "Chennai", "Tamil Nadu", "600086"],
  ["9 Altinho Hill", "Panaji", "Goa", "403001"],
  ["Flat 1204, Tower C, Prestige Shantiniketan, Whitefield Main Road", "Bengaluru", "Karnataka", "560048"],
  ["3 Ballygunge Place", "Kolkata", "West Bengal", "700019"],
] as const;
const PRODUCTS = [
  ["Handloom cotton throw", 149900],
  ["Brass table lamp", 324900],
  ["Blue pottery mug, set of 4", 119600],
  ["Jute floor rug, 4 × 6 ft", 275000],
  ["Sheesham serving tray", 89900],
  ["Block-print cushion cover", 45000],
] as const;
const PROJECTS = ["store-website", "checkout", "stock-sync"];
const COMMITS = ["Show delivery date on the order page", "Fix rounding on discounts", "Update the size guide"];

const pick = <T>(list: readonly T[]) => list[randomInt(list.length)]!;
const token = (n = 18) => randomBytes(n).toString("base64url").replace(/[-_]/g, "x").slice(0, n);
const seconds = (d: Date) => Math.floor(d.getTime() / 1000);
export const orderNumber = () => `#${randomInt(10_000, 99_999)}`;
const emailOf = (name: string) => `${name.toLowerCase().replace(/[^a-z ]/g, "").split(" ").join(".")}@example.com`;

type Person = readonly [name: string, line1: string, city: string, state: string, postalCode: string];
const person = (): Person => [`${pick(FIRST)} ${pick(LAST)}`, ...pick(HOMES)];

export type Basket = { person: Person; product: (typeof PRODUCTS)[number]; quantity: number; delivery: number };
/** Names and delivery charges vary enough that two random orders don't look like the same person paying twice. */
export const someone = (): Basket => ({ person: person(), product: pick(PRODUCTS), quantity: randomInt(1, 4), delivery: randomInt(0, 300) * 100 });

/** Shaped like the real thing, so the same reader and the same signature check handle both. All people are made up. */
export function order(at = new Date(), { person, product, quantity, delivery }: Basket = someone()): Sample {
  const [name, line1, city, state, postal_code] = person;
  const amount = product[1] * quantity + delivery;
  const externalId = `evt_${token(24)}`;
  const type = "payment_intent.succeeded";
  const body = {
    id: externalId,
    object: "event",
    created: seconds(at),
    livemode: false,
    type,
    data: {
      object: {
        id: `pi_${token(24)}`,
        object: "payment_intent",
        amount,
        amount_received: amount,
        currency: "inr",
        receipt_email: emailOf(name),
        status: "succeeded",
        metadata: { order: orderNumber(), items: `${quantity} × ${product[0]}` },
        shipping: { name, address: { line1, city, state, postal_code, country: "IN" } },
      },
    },
  };
  return { source: "stripe", externalId, type, raw: JSON.stringify(body), email: emailOf(name), amount, customer: name };
}

function refund(at: Date): Sample {
  const [name] = person();
  const externalId = `evt_${token(24)}`;
  const amount = pick(PRODUCTS)[1];
  const type = "charge.refunded";
  const body = {
    id: externalId, object: "event", created: seconds(at), livemode: false, type,
    data: { object: { id: `ch_${token(24)}`, object: "charge", amount, amount_refunded: amount, currency: "inr", billing_details: { name, email: emailOf(name) }, metadata: { order: orderNumber() } } },
  };
  return { source: "stripe", externalId, type, raw: JSON.stringify(body) };
}

function stock(at: Date): Sample {
  const type = "inventory_levels/update";
  const body = { inventory_item_id: randomInt(10_000_000, 99_999_999), location_id: 655441491, title: pick(PRODUCTS)[0], available: randomInt(0, 60), updated_at: at.toISOString() };
  return { source: "shopify", externalId: crypto.randomUUID(), type, raw: JSON.stringify(body) };
}

function address(at: Date): Sample {
  const [name, address1, city, province, zip] = person();
  const [first_name, ...rest] = name.split(" ");
  const type = "orders/updated";
  const body = {
    id: randomInt(100_000_000, 999_999_999), name: orderNumber(), updated_at: at.toISOString(),
    customer: { first_name, last_name: rest.join(" ") },
    shipping_address: { address1, city, province, zip, country: "India" },
  };
  return { source: "shopify", externalId: crypto.randomUUID(), type, raw: JSON.stringify(body) };
}

function code(at: Date): Sample {
  const body = {
    ref: "refs/heads/main",
    repository: { name: pick(PROJECTS) },
    pusher: { name: pick(["riya", "dev", "nisha"]) },
    head_commit: { id: randomBytes(20).toString("hex"), message: pick(COMMITS), timestamp: at.toISOString() },
  };
  return { source: "github", externalId: crypto.randomUUID(), type: "push", raw: JSON.stringify(body) };
}

export function sample(kind: SampleKind, at = new Date()): Sample {
  // About half of everything a store gets is orders.
  const real = kind === "mixed" ? pick(["order", "order", "order", "order", "stock", "stock", "address", "refund", "code"] as const) : kind;
  if (real === "order") return order(at);
  return { refund, stock, address, code }[real](at);
}
