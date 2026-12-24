import { money } from "@/lib/money";
import type { HeldFor, Status, Tone, Worth } from "@/lib/view";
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
export const between = (from: string, to: string) => lasting(Date.parse(to) - Date.parse(from));

export const amount = (n: number | null, currency: string | null) => (n === null ? "" : money(n, currency ?? undefined));
export const worth = (w: Worth) => (w.amount === null || !w.orders ? "" : ` worth ${amount(w.amount, w.currency)}`);
