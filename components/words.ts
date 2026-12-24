import { money } from "@/lib/money";
import type { Days, HeldFor, OutageView, Status, Tone, Worth } from "@/lib/view";
import type { IconName } from "./ui";

export const STATUS: Record<Status, [label: string, tone: Tone, icon: IconName]> = {
  needs: ["Held", "red", "alert"],
  missed: ["Missed", "red", "x"],
  kept: ["Kept safe", "amber", "box"],
  moving: ["On its way", "blue", "send"],
  recovered: ["Recovered", "green", "check"],
  ok: ["Arrived", "green", "check"],
  closed: ["Closed", "grey", "minus"],
};

export const WHY: Record<HeldFor, string> = {
  unclear: "May already be there",
  paid_twice: "May have paid twice",
  typed_by_hand: "May have been typed in by hand",
  refused: "The app said no",
  gave_up: "Keeps failing",
};

export const count = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en-IN")} ${n === 1 ? one : many}`;
export const updates = (n: number) => count(n, "update");

const time = new Intl.DateTimeFormat("en-IN", { hour: "numeric", minute: "2-digit", hour12: true });
const day = new Intl.DateTimeFormat("en-IN", { weekday: "short", day: "numeric", month: "short" });
const exact = new Intl.DateTimeFormat("en-IN", { hour: "numeric", minute: "2-digit", second: "2-digit", hour12: true });

export const clock = (at: string) => time.format(new Date(at));
export const clockWithSeconds = (at: string) => exact.format(new Date(at));
export const today = (at: string) => `${day.format(new Date(at))}, ${clock(at)}`;
/** "3:10 pm", or "Tue, 23 Dec, 3:10 pm" when it wasn't today. */
export const when = (at: string, now: string) => (new Date(at).toDateString() === new Date(now).toDateString() ? clock(at) : today(at));

export function lasting(ms: number) {
  const s = Math.max(1, Math.round(ms / 1000));
  if (s < 60) return count(s, "second");
  const m = Math.round(s / 60);
  if (m < 60) return count(m, "minute");
  const h = Math.floor(m / 60);
  return m % 60 ? `${count(h, "hour")} ${m % 60} min` : count(h, "hour");
}
/** "Test store was down for 6 seconds at 6:30 pm", or "dropped 3 times between 6:28 pm and 6:30 pm, down for 48 seconds in all". */
export function wasDown(o: OutageView, now: string) {
  const who = o.who ?? "Holdfast";
  const long = lasting(o.downSeconds * 1000);
  const [from, to] = [when(o.startedAt, now), when(o.endedAt ?? now, now)];
  const during = from === to ? `${dayOf(o.startedAt, now) ? "on" : "at"} ${from}` : null;
  return o.times > 1 ? `${who} dropped ${o.times === 2 ? "twice" : `${o.times} times`} ${during ?? `between ${from} and ${to}`}, down for ${long} in all.` : `${who} was down for ${long}${during ? ` ${during}` : `, from ${from} to ${to}`}.`;
}

export const PERIOD: Record<Days, string> = { 1: "Last 24 hours", 7: "Last 7 days", 30: "Last 30 days", 0: "Everything" };
export const inPeriod = (d: Days) => (d ? `in the ${PERIOD[d].toLowerCase()}` : "so far");

const date = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short" });
/** The day, for a list where the time alone would be read as today. Empty when it is today. */
export function dayOf(at: string, now: string) {
  const midnight = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((midnight(new Date(now)) - midnight(new Date(at))) / 86_400_000);
  return days === 0 ? "" : days === 1 ? "Yesterday" : date.format(new Date(at));
}

export const between = (from: string, to: string) => lasting(Date.parse(to) - Date.parse(from));

export const amount = (n: number | null, currency: string | null) => (n === null ? "" : money(n, currency ?? undefined));
export const worth = (w: Worth) => (w.amount === null || !w.orders ? "" : ` worth ${amount(w.amount, w.currency)}`);
