import type { Today } from "@/lib/view";
import type { BannerContent } from "./banner";
import { between, clock, count, lasting, updates, inPeriod, wasDown, worth } from "./words";

const RED_AFTER_MS = 15 * 60_000;
const orders = (n: number) => count(n, "paid order");

export type Does = "getBack" | "checkNow" | "copyNote" | "turnOn" | "showNeeds" | "gotIt";

/** Picks the single most important thing to say. The order of these lines is the order of urgency. */
export function bannerFor(t: Today): Omit<BannerContent, "actions"> & { does?: { label: string; what: Does; second?: boolean }[] } {
  const { counts, outage } = t;
  const down = t.apps.filter((a) => a.state === "down");

  if (!t.receiverOn)
    return { tone: "red", loud: true, icon: "alert", title: "Holdfast is switched off for a test", text: "Nothing sent now reaches us. When it’s back on, we compare lists with the senders and find what we missed.", does: [{ label: "Turn it back on", what: "turnOn" }] };
  if (t.comparing) return { tone: "blue", icon: "search", title: "Holdfast is back. Finding what it missed.", text: "Comparing our list with what each sender says it sent, ID by ID." };

  if (counts.missed) {
    const { missed } = t.worth;
    const long = outage && !outage.who && outage.endedAt ? `Holdfast was down for ${lasting(outage.downSeconds * 1000)}. Someone may have typed orders in by hand, so we’re asking first.` : "We’re asking first, as you set in Connections.";
    return {
      tone: "red", loud: true, icon: "alert",
      title: `${updates(counts.missed)} ${counts.missed === 1 ? "was" : "were"} missed. We can get ${counts.missed === 1 ? "it" : "them"} back.`,
      text: `${missed.orders ? `${orders(missed.orders)}${worth(missed)} among them. ` : ""}${long}`,
      does: [{ label: counts.missed === 1 ? "Get it back" : `Get all ${counts.missed.toLocaleString("en-IN")} back`, what: "getBack" }],
    };
  }

  if (down.length) {
    const first = down.reduce((a, b) => ((a.downSince ?? "") <= (b.downSince ?? "") ? a : b));
    const since = first.downSince ?? t.now;
    const waiting = down.reduce((sum, a) => sum + a.waiting, 0);
    const isLong = Date.parse(t.now) - Date.parse(since) > RED_AFTER_MS;
    const who = down.length === 1 ? first.name : `${down.slice(0, -1).map((a) => a.name).join(", ")} and ${down.at(-1)!.name}`;
    const are = down.length === 1 ? "is" : "are";
    const does = [{ label: "Check now", what: "checkNow" as const }, { label: "Copy a note for the team", what: "copyNote" as const, second: true }];
    return isLong
      ? { tone: "red", loud: true, icon: "alert", title: `${who} ${down.length === 1 ? "has" : "have"} been down for ${between(since, t.now)}. Someone needs to look.`, text: `${updates(waiting)} kept safe. They go out by themselves once it’s back.`, does }
      : { tone: "amber", loud: true, icon: "clock", title: `${who} ${are} down. Nothing is lost.`, text: `${waiting ? `${updates(waiting)} kept safe, and will go out when it’s back.` : "New updates will be kept safe until it’s back."} If it’s still down at ${clock(new Date(Date.parse(since) + RED_AFTER_MS).toISOString())}, this turns red.`, does };
  }

  if (outage?.endedAt && !outage.finishedAt && outage.tally.left) {
    const { total, left } = outage.tally;
    return { tone: "blue", icon: "refresh", title: outage.who ? `${outage.who} is back. Sending what we kept.` : "Getting back what was missed", text: `${total - left} of ${total} done, paid orders first. You don’t need to do anything.`, progress: (total - left) / total };
  }

  if (counts.needs)
    return { tone: "red", loud: true, icon: "alert", title: `${counts.needs.toLocaleString("en-IN")} ${counts.needs === 1 ? "update needs" : "updates need"} your attention`, text: "They’re held, not lost. Open one to see what happened and what to do.", does: [{ label: counts.needs === 1 ? "Open it" : "Open the first one", what: "showNeeds" }] };

  if (outage?.finishedAt && outage.endedAt) {
    const was = wasDown(outage, t.now);
    const { closed } = outage.tally;
    const { outages, recovered } = t.away;
    const does = [{ label: "Got it", what: "gotIt" as const, second: true }];
    if (!outages) return { tone: "green", icon: "check", title: "Back to normal. Nothing was missed.", text: was, does };
    if (outages > 1) return { tone: "green", icon: "check", title: `${updates(recovered)} recovered since you last checked`, text: `${outages} outages, all over, and nothing needs you. The latest: ${was}`, does };
    return { tone: "green", icon: "check", title: `${updates(recovered)} recovered. Nothing needs you.`, text: `${was} ${outage.who ? "We sent what we’d kept when it came back." : "We found what was missed and got it back."}${closed ? ` You left out ${closed}.` : ""}`, does };
  }

  if (!counts.all)
    return t.everReceived
      ? { tone: "grey", icon: "clock", title: `Nothing came in ${inPeriod(t.days)}`, text: "That’s fine if your store was quiet. If it wasn’t, check that the senders have the right address in Connections." }
      : { tone: "grey", icon: "flask", title: "Nothing has come in yet", text: "Send some made-up orders to see how it works, or connect Stripe, Shopify or GitHub." };
  if (counts.waiting) return { tone: "green", icon: "check", title: "Everything is arriving", text: `${updates(counts.all)} ${inPeriod(t.days)}. ${counts.waiting.toLocaleString("en-IN")} on the way right now.` };
  const last = t.lastReceivedAt ? ` The last one came ${between(t.lastReceivedAt, t.now)} ago.` : "";
  return { tone: "green", icon: "check", title: "Everything is arriving", text: `${updates(counts.all)} ${inPeriod(t.days)}, all dealt with.${last}` };
}
