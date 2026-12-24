import type { Lab, LabApp, LastSend } from "@/lib/lab-view";
import type { BannerContent } from "./banner";
import { count, lasting } from "./words";

const NOUN: Record<string, [one: string, many: string]> = {
  mixed: ["update", "updates"],
  order: ["paid order", "paid orders"],
  refund: ["refund", "refunds"],
  stock: ["stock change", "stock changes"],
  address: ["address change", "address changes"],
  code: ["code push", "code pushes"],
};
const noun = (s: LastSend, n = s.total) => (NOUN[s.kind] ?? NOUN.mixed!)[n === 1 ? 0 : 1];
export const theSent = (s: LastSend) => (s.again ? "the last one again" : count(s.total, noun(s, 1), noun(s, 2)));

type Said = Omit<BannerContent, "actions"> & { turnOn?: "Holdfast" | LabApp["name"] };

/** Says what became of the updates you just sent, from the moment you press Send until all of them are dealt with. */
export function lastSendBanner(s: LastSend, lab: Lab, store: LabApp, email: LabApp): Said | null {
  const one = s.total === 1;
  const yours = one ? `Your ${noun(s)}` : `Your ${s.total} ${noun(s)}`;
  const all = one ? `Your ${noun(s)}` : `All ${s.total} ${noun(s)}`;
  const they = one ? "It" : "They";

  if (!lab.receiverOn)
    return s.unsaved
      ? { tone: "red", loud: true, icon: "alert", title: `Holdfast is off. ${yours} never arrived.`, text: "The sender still has its own list. Turn Holdfast back on and we’ll find what’s missing.", turnOn: "Holdfast" }
      : { tone: "red", loud: true, icon: "alert", title: "Holdfast is off. Nothing can reach it.", text: "Send something now, then turn it back on and see if it’s found.", turnOn: "Holdfast" };
  if (lab.comparing || (s.unsaved && !s.missed)) return { tone: "blue", icon: "search", title: "Holdfast is back. Finding what it missed.", text: "Comparing our list with the sender’s, ID by ID." };
  if (s.missed) return { tone: "amber", loud: true, icon: "search", title: `Holdfast is back and found ${s.missed === s.total ? all.toLowerCase() : `${s.missed} it missed`}.`, text: "You asked to be asked first. Open Today and press Get back." };

  const down = store.mode === "down" ? store : email.mode === "down" ? email : null;
  if (down) {
    const [mine, theirs, other] = down === store ? [s.store, s.email, email] : [s.email, s.store, store];
    const waiting = mine.kept + mine.moving;
    const rest = other.mode === "down" ? `${other.name} is down too.` : theirs.arrived === s.total ? `${other.name} already has ${one ? "it" : `all ${s.total}`}.` : `${other.name} has ${theirs.arrived} of ${s.total} so far.`;
    return waiting
      ? { tone: "amber", loud: true, icon: "box", title: `${down.name} is down. ${yours} ${one ? "is" : "are"} kept safe.`, text: `${rest} Turn ${down === store ? "the store" : "email"} back on and ${one ? "it goes" : "they go"} out by ${one ? "itself" : "themselves"}.`, turnOn: down.name }
      : { tone: "amber", loud: true, icon: "clock", title: `${down.name} is down. Nothing is lost.`, text: "Send something now and watch where it goes.", turnOn: down.name };
  }

  if (s.again) {
    if (lab.queued) return { tone: "blue", icon: "refresh", title: "Sending the last one again", text: "It has the same ID as before." };
    return { tone: "green", icon: "check", title: "Sent again, and skipped.", text: "Holdfast already had that ID, so your apps didn’t get it a second time." };
  }

  const arrived = Math.min(s.store.arrived, s.email.arrived);
  const held = s.store.held + s.email.held;
  const left = s.store.kept + s.store.moving + s.email.kept + s.email.moving + (s.total - s.saved);
  const back = s.store.kept + s.store.late > 0 ? store.name : s.email.kept + s.email.late > 0 ? email.name : null;
  if (left > 0)
    return {
      tone: "blue", icon: back ? "refresh" : "send",
      title: back ? `${back} is back. Sending your ${one ? "" : `${s.total} `}${noun(s)}.` : `Sending your ${one ? "" : `${s.total} `}${noun(s)}`,
      text: `Test store has ${s.store.arrived} of ${s.total}, Test email has ${s.email.arrived} of ${s.total}.`,
      progress: (s.store.arrived + s.email.arrived + held) / (s.total * 2),
    };
  if (held) return { tone: "red", loud: true, icon: "alert", title: `${arrived} arrived. ${held} ${held === 1 ? "needs" : "need"} you.`, text: "They may be double orders, so we held them. Open Today to decide." };

  const clean = s.twice ? `${s.twice} went out twice.` : "None lost, none sent twice.";
  if (s.found) return { tone: "green", icon: "check", title: `Holdfast is back. ${all} arrived.`, text: `It missed ${s.found === s.total ? (one ? "it" : "them") : s.found} while it was off, then found and delivered ${s.found === 1 ? "it" : "them"} by itself. ${clean}` };
  if (back) return { tone: "green", icon: "check", title: `${back} is back. ${all} arrived.`, text: `${they} waited ${lasting(s.waitedSeconds * 1000)} while it was down. ${clean}` };
  return { tone: "green", icon: "check", title: `${all} arrived at both apps.`, text: `${clean} Now set an app to Down and send again.` };
}
