import { SOURCE_LABEL } from "@/lib/sources";
import type { Affected, ReportFacts } from "@/lib/report";
import type { OutageView } from "@/lib/view";
import { amount, clockWithSeconds, count, dayOf, lasting, updates, wasDown, when, WHY } from "./words";

/** After an outage each team asks a different question, so each gets its own answer from the same facts. */
export type Team = "everyone" | "support" | "ops" | "marketing" | "tech";
export const TEAMS: [Team, string][] = [
  ["everyone", "Everyone"],
  ["support", "Customer support"],
  ["ops", "Operations"],
  ["marketing", "Marketing"],
  ["tech", "Tech"],
];
/** These two name customers, so they shouldn't go to a wide channel. */
export const NAMES_PEOPLE: Team[] = ["support", "ops"];

const orders = (n: number) => count(n, "paid order");
const section = (title: string, lines: string[]) => (lines.length ? `${title}\n${lines.map((l) => `- ${l}`).join("\n")}` : "");
const join = (...parts: (string | false | null | undefined)[]) => parts.filter(Boolean).join("\n\n");

export function writeReport(team: Team, o: OutageView, facts: ReportFacts | null, now: string): string {
  const { total, back, needs, closed } = o.tally;
  const lost = total - back - needs - closed;
  const started = wasDown(o, now);
  const wait = o.longestWaitSeconds ? lasting(o.longestWaitSeconds * 1000) : null;
  const lostLine = lost === 0 ? "None lost." : `${lost} not accounted for.`;

  if (team === "everyone" || !facts)
    return [
      started,
      `${updates(total)} ${total === 1 ? "was" : "were"} ${o.who ? "kept safe" : "missed, then found"}: ${o.bySource.map((s) => `${s.total} from ${SOURCE_LABEL[s.source]}`).join(", ")}.`,
      `${back} delivered since. ${needs ? `${needs} still being checked by hand. ` : ""}${closed ? `${closed} left out on purpose. ` : ""}${lostLine}`,
      wait && `The longest any of them waited was ${wait}${o.longestWaitSeconds! > o.downSeconds ? ", catching up included" : ""}.`,
    ].filter(Boolean).join("\n");

  const where = o.who ?? "your apps";
  const of = (kind: Affected["kind"], state?: Affected["state"]) => facts.updates.filter((u) => u.kind === kind && (!state || u.state === state));
  const paid = of("order");
  const number = (u: Affected) => (u.orderNo ? `order ${u.orderNo}` : u.subtitle.toLowerCase());
  const reason = (u: Affected) => (u.heldFor ? WHY[u.heldFor].toLowerCase() : "still being checked");

  if (team === "support") {
    const who = (u: Affected) => [`${u.title}${u.email && u.email !== u.title ? ` (${u.email})` : ""}`, number(u), amount(u.amount, u.currency)].filter(Boolean).join(", ");
    if (!paid.length && !of("refund").length) return join(started, "No customer’s order or refund was affected.");
    return join(
      started,
      facts.makesOrders
        ? "These customers paid, but their order was late. They may ask where it is."
        : `Orders and refunds went through as normal. Only ${where} heard about these late, so a customer may ask why they got nothing from us.`,
      section(facts.makesOrders ? "Order is in now, so you can tell them it’s fine:" : `${where} has these now:`, of("order", "in").map((u) => `${who(u)}, paid ${when(u.sentAt, now)}${u.arrivedAt ? `, in at ${when(u.arrivedAt, now)}` : ""}`)),
      section("Still being checked, so please don’t promise anything yet:", [...of("order", "held"), ...of("refund", "held")].map((u) => `${who(u)}: ${reason(u)}`)),
      section("Refunds that were late but are done:", of("refund", "in").map(who)),
      section("Left out on purpose. Ask us before you reply:", [...of("order", "out"), ...of("refund", "out")].map(who)),
    );
  }

  if (team === "ops") {
    if (!facts.makesOrders) return join(started, `Nothing for you to do. Orders, refunds and stock reached the store as normal. Only ${where} was late.`);
    const parcel = (u: Affected) => [number(u), u.title, amount(u.amount, u.currency)].filter(Boolean).join(", ");
    const latest = new Map(of("stock", "in").map((u) => [u.title, u.subtitle])); // oldest first, so the last one wins
    const parts = [
      section("Pack these first. They came in late, oldest at the top:", of("order", "in").map((u) => `${parcel(u)}, paid ${when(u.sentAt, now)}`)),
      section("Don’t pack these yet:", of("order", "held").map((u) => `${parcel(u)}: ${reason(u)}`)),
      section("Refunds that came in late. Check these haven’t been packed:", of("refund").map(parcel)),
      section("Address changes that came in late. Check the label:", of("address").map((u) => [u.orderNo && `order ${u.orderNo}`, u.title].filter(Boolean).join(", "))),
      section("Stock changes that came in late. The store may have sold on an old count:", [...latest].map(([product, change]) => `${product}: ${change.toLowerCase()}`)),
    ].filter(Boolean);
    return join(started, ...(parts.length ? parts : ["Nothing for you to do. No orders, refunds, addresses or stock were affected."]));
  }

  if (team === "marketing") {
    const oneCurrency = new Set(paid.map((u) => u.currency)).size === 1 && paid.every((u) => u.amount !== null);
    const value = oneCurrency ? ` worth ${amount(paid.reduce((sum, u) => sum + u.amount!, 0), paid[0]!.currency)}` : "";
    const checking = of("order", "held").length;
    return join(
      started,
      [
        !facts.makesOrders
          ? `Were customers affected? Their orders went through as normal. ${where} got ${updates(total)} late.`
          : paid.length
            ? `Were customers affected? Yes. ${orders(paid.length)}${value} ${paid.length === 1 ? "was" : "were"} held up${wait ? `, for ${wait} at most` : ""}.`
            : "Were customers affected? No paid orders were.",
        `Is it over? Yes, since ${when(o.finishedAt ?? o.endedAt ?? now, now)}.${checking ? ` ${orders(checking)} ${checking === 1 ? "is" : "are"} still being checked by hand.` : ""}`,
        `Was anything lost? ${lost === 0 ? "No." : `${updates(lost)} not accounted for.`}`,
      ].join("\n"),
    );
  }

  const at = (t: string) => `${dayOf(t, now) ? `${dayOf(t, now)}, ` : ""}${clockWithSeconds(t)}`;
  return join(
    started,
    [
      `Stopped: ${at(o.startedAt)}`,
      o.endedAt && `Came back: ${at(o.endedAt)}`,
      o.finishedAt && `All caught up: ${at(o.finishedAt)}`,
      facts.problem && `What we saw: ${facts.problem}`,
      o.times > 1 && `Drops: ${o.times}, counted as one outage`,
      `Affected: ${updates(total)} (${o.bySource.map((s) => `${SOURCE_LABEL[s.source]} ${s.total}`).join(", ")})`,
      `Delivered since: ${back}. Held: ${needs}. Left out: ${closed}. Lost: ${lost}.`,
      wait && `Longest wait: ${wait}`,
      o.who
        ? "How it recovered: we stopped sending, tried one waiting update until it worked, then sent the rest, paid orders first."
        : "How it recovered: we compared our list with each sender’s by ID, and fetched what never reached us.",
    ].filter(Boolean).join("\n"),
    section("Held, by the sender’s ID:", facts.updates.filter((u) => u.state === "held").map((u) => `${u.externalId}: ${reason(u)}`)),
  );
}
