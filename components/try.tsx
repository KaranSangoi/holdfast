"use client";

import Link from "next/link";
import { useState } from "react";
import { clearAllTests, repeatLast, runTest, sendSamples, stopTests, switchApp, switchHoldfast } from "@/app/actions";
import type { SampleKind } from "@/lab/samples";
import type { TestName } from "@/lab/tests";
import type { Mode } from "@/lab/controls";
import type { Lab, LabApp, LabShow, LabSlip, LastSend, SendCounts } from "@/lib/lab-view";
import { Banner, type BannerContent } from "./banner";
import { useAct, useLive, useNews, useReady } from "./live";
import { PageHead } from "./shell";
import { Skeleton } from "./skeleton";
import { Button, Card, Chip, Empty, FIELD, Icon, Seg } from "./ui";
import { lastSendBanner } from "./try-banner";
import { amount, clock, count, dayOf, updates } from "./words";

const TESTS: [id: TestName, title: string, what: string][] = [
  ["store-down", "The store goes down", "Turn the store off, send 12 updates, then turn it back on."],
  ["rush", "100 updates in 10 seconds", "A sudden rush, with everything working."],
  ["one-app-down", "One app fails, the other works", "Email is down. The store should still get its copy at once."],
  ["repeat", "The same order sent 3 times", "It should be saved once and delivered once."],
  ["we-are-down", "Holdfast itself goes down", "8 updates arrive while we’re off. We find them after."],
  ["doubtful", "Someone pays twice in an outage", "The store is down, so one customer pays again, and another order gets typed in by hand."],
  ["long-outage", "Holdfast is down for 2 hours", "40 updates dated over the last 2 hours. We find them, but ask you before sending."],
];

const ROWS = 20;
const SHOW: [LabShow, string, string][] = [
  ["all", "All", "bg-grey-tint text-grey-text"],
  ["last", "Just sent", "bg-blue-tint text-blue-text"],
  ["needs", "Needs you", "bg-red text-white"],
  ["missed", "Missed", "bg-red text-white"],
  ["waiting", "Kept safe", "bg-amber-tint text-amber-text"],
  ["recovered", "Recovered", "bg-green-tint text-green-text"],
];

const SLIP: Record<LabSlip, [tone: "green" | "amber" | "blue" | "red" | "grey", icon: "check" | "box" | "send" | "x" | "alert" | "minus", label: string]> = {
  arrived: ["green", "check", "Arrived"],
  recovered: ["green", "check", "Recovered"],
  kept: ["amber", "box", "Kept safe"],
  moving: ["blue", "send", "On its way"],
  held: ["red", "alert", "Held"],
  closed: ["grey", "minus", "Not sent"],
  missed: ["red", "x", "Missed"],
  none: ["grey", "minus", "Not sent"],
};

export function TryItOut() {
  const ready = useReady();
  const [show, setShow] = useState<LabShow>("all");
  const [limit, setLimit] = useState(ROWS);
  const { data: lab, lostAt, refresh } = useLive<Lab>(`/api/lab?show=${show}&limit=${limit}`, 900);
  const { busy, act } = useAct(refresh);
  const [kind, setKind] = useState<SampleKind>("mixed");
  const [many, setMany] = useState(10);
  useNews(lab?.news);
  if (!ready || !lab) return lostAt ? <PageHead title="Try it out" lostAt={lostAt} /> : <Skeleton title="Try it out" />;

  const running = lab.runs.find((r) => r.running);
  const passed = lab.runs.filter((r) => r.passed).length;
  const store = lab.apps.find((a) => a.name === "Test store")!;
  const email = lab.apps.find((a) => a.name === "Test email")!;
  const locked = !!running || !!busy;

  return (
    <>
      <PageHead title="Try it out" note="Real updates through the real system. Only the people and orders are made up." lostAt={lostAt}>
        <div className="flex flex-wrap gap-2 sm:ml-auto">
          {lab.sent > 0 && (
            <Button disabled={!!busy} onClick={() => act("clear", clearAllTests)}>
              Clear tests
            </Button>
          )}
        </div>
      </PageHead>
      <div className="grid gap-3 sm:gap-[18px]">
        <Banner {...labBanner(lab, store, email, !!running, (name, mode) => act("switch", () => switchApp(name, mode)), () => act("switch", () => switchHoldfast(true)))} />
        <div className="grid items-start gap-3 sm:gap-[18px] lg:grid-cols-[minmax(300px,360px)_minmax(0,1fr)]">
          <Card
            title="What can go wrong"
            aside={
              running ? (
                <Button className="min-h-11" disabled={!!busy} onClick={() => act("stop", stopTests)}>
                  Stop
                </Button>
              ) : (
                <Button kind="main" disabled={!!busy} onClick={() => act("all", () => runTest("all"))}>
                  {passed ? "Run all again" : "Run all 7"}
                </Button>
              )
            }
          >
            <ol>
              {TESTS.map(([id, title, what]) => {
                const run = lab.runs.find((r) => r.test === id);
                const on = !!run?.running;
                const failed = run?.passed === false;
                return (
                  <li key={id} className={`flex flex-wrap items-start gap-x-3 gap-y-2 border-b border-line px-[18px] py-3.5 last:border-b-0 ${on ? "bg-pick" : ""}`}>
                    <div className="min-w-0 flex-1">
                      <h3 className="leading-snug">{title}</h3>
                      <p className={`mt-0.5 text-sm ${failed ? "text-red-text" : "text-soft"}`}>{run?.result && !on ? run.result : what}</p>
                      <div className="mt-2 empty:hidden" aria-live="polite">
                        {on ? (
                          <Chip tone="blue" icon="refresh">
                            Running, {Math.round(run.seconds)} s
                          </Chip>
                        ) : run?.passed ? (
                          <Chip tone="green" icon="check">
                            Passed in {Math.max(1, Math.round(run.seconds))} s
                          </Chip>
                        ) : failed ? (
                          <Chip tone="red" icon="x">
                            Did not pass
                          </Chip>
                        ) : null}
                      </div>
                    </div>
                    {!on && (
                      <Button aria-label={`Run: ${title}`} className="min-w-[72px]" disabled={locked} onClick={() => act(id, () => runTest(id))}>
                        {run && run.passed !== null ? "Again" : "Run"}
                      </Button>
                    )}
                  </li>
                );
              })}
            </ol>
          </Card>

          <div className="grid min-w-0 gap-3 sm:gap-[18px]">
            <Card title="Do it yourself" aside={running ? "The running test is using the switches" : undefined}>
              <div className="grid gap-3 p-[18px] xl:grid-cols-[minmax(0,1fr)_22px_minmax(0,0.95fr)_22px_minmax(0,1.3fr)] xl:items-center">
                <div className="grid gap-2.5 rounded-lg border border-line p-3.5">
                  <label className="grid gap-1.5">
                    <span className="font-semibold">Send</span>
                    <select value={kind} onChange={(e) => setKind(e.target.value as SampleKind)} className={`${FIELD} px-2.5`}>
                      <option value="mixed">A mix</option>
                      <option value="order">Paid orders</option>
                      <option value="refund">Refunds</option>
                      <option value="stock">Stock changes</option>
                      <option value="address">Address changes</option>
                      <option value="code">Code pushes</option>
                    </select>
                  </label>
                  <Seg label="How many" value={many} options={[[1, "1"], [10, "10"], [100, "100"]]} onPick={setMany} />
                  <Button kind="main" icon="send" disabled={!!busy} onClick={() => act("send", () => sendSamples(kind, many))}>
                    Send {many}
                  </Button>
                  <Button kind="quiet" className="text-sm" disabled={!!busy || !lab.canRepeat} onClick={() => act("repeat", repeatLast)}>
                    Repeat last
                  </Button>
                </div>
                <Arrow broken={!lab.receiverOn} />
                <div className={`grid gap-2 rounded-lg p-3.5 ${lab.receiverOn ? "border border-line" : "border-2 border-red bg-[#fff8f6]"}`}>
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold">Holdfast</span>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={lab.receiverOn}
                      aria-label="Holdfast is on"
                      disabled={locked}
                      onClick={() => act("switch", () => switchHoldfast(!lab.receiverOn))}
                      className="flex min-h-11 items-center gap-2 font-semibold disabled:opacity-55"
                    >
                      {lab.receiverOn ? "On" : "Off"}
                      <span className={`relative h-[26px] w-[46px] rounded-full ${lab.receiverOn ? "bg-green" : "bg-grey"}`}>
                        <span className={`absolute top-[3px] size-5 rounded-full bg-white transition-[left] ${lab.receiverOn ? "left-[23px]" : "left-[3px]"}`} />
                      </span>
                    </button>
                  </div>
                  <p className="text-sm text-soft">
                    {lab.saved.toLocaleString("en-IN")} saved
                    {lab.repeats > 0 && `, ${count(lab.repeats, "repeat")} skipped`}
                  </p>
                  {lab.missed + lab.unsaved > 0 && (
                    <span>
                      <Chip tone="red" icon="x">
                        {lab.missed + lab.unsaved} missed
                      </Chip>
                    </span>
                  )}
                </div>
                <Arrow broken={store.mode === "down" && email.mode === "down"} />
                <div className="grid gap-2.5">
                  {lab.apps.map((a) => (
                    <TestAppCard key={a.name} app={a} last={lab.last} disabled={locked} onMode={(m) => act("switch", () => switchApp(a.name, m))} />
                  ))}
                </div>
              </div>
            </Card>
            <Card title="Latest updates" aside={lab.queued ? `${lab.queued} still to go` : "Newest first"}>
              {lab.counts.all > 0 && (
                <div className="flex [scrollbar-width:none] overflow-x-auto border-b border-line px-1.5">
                  {SHOW.map(([key, label, look]) => (
                    <button
                      key={key}
                      type="button"
                      aria-pressed={show === key}
                      onClick={() => (setShow(key), setLimit(ROWS))}
                      className={`flex min-h-[46px] flex-none items-center gap-1.5 px-2.5 whitespace-nowrap -outline-offset-2 ${show === key ? "font-bold shadow-[inset_0_-3px_0_var(--color-navy)]" : "font-medium text-soft hover:text-ink"}`}
                    >
                      {label}
                      <span className={`min-w-6 rounded-[5px] px-[7px] py-px text-center text-xs font-bold ${lab.counts[key] ? look : "bg-grey-tint text-soft"}`}>{lab.counts[key].toLocaleString("en-IN")}</span>
                    </button>
                  ))}
                </div>
              )}
              {lab.unsaved > 0 && (
                <p className="border-b border-red-line bg-red-tint px-4 py-2.5 text-red-text">
                  {updates(lab.unsaved)} {lab.unsaved === 1 ? "isn’t" : "aren’t"} in this list, because Holdfast was off when {lab.unsaved === 1 ? "it was" : "they were"} sent. Turn it back on and {lab.unsaved === 1 ? "it" : "they"}’ll appear.
                </p>
              )}
              {lab.rows.length ? (
                <>
                  <div className={`hidden min-h-10 items-center gap-x-3 border-b border-line bg-head px-4 text-sm font-semibold text-soft sm:grid ${LAB_COLUMNS}`}>
                    <span>Update</span>
                    <span className="text-right">Amount</span>
                    <span className="text-right">Sent</span>
                    <span>Test store</span>
                    <span>Test email</span>
                  </div>
                  <ul>
                    {lab.rows.map((r) => (
                      <li key={r.id} className={`border-b border-line last:border-b-0 ${r.mine && show !== "last" ? "bg-pick shadow-[inset_3px_0_0_var(--color-blue)]" : ""}`}>
                        <Link href={`/?event=${r.id}`} className={`grid min-h-[58px] grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 px-4 py-2 -outline-offset-2 hover:bg-head ${LAB_COLUMNS}`}>
                          <span className="min-w-0">
                            <span className="block truncate font-bold">{r.title}</span>
                            <span className="block truncate text-sm text-soft">{r.subtitle}</span>
                          </span>
                          <span className="text-right font-semibold">{amount(r.amount, r.currency)}</span>
                          <span className="text-right text-sm text-soft max-sm:hidden">
                            {clock(r.sentAt)}
                            {dayOf(r.sentAt, new Date().toISOString()) && <span className="block">{dayOf(r.sentAt, new Date().toISOString())}</span>}
                          </span>
                          <Slip name="Store" slip={r.store} />
                          <Slip name="Email" slip={r.email} />
                        </Link>
                      </li>
                    ))}
                  </ul>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-line px-4 py-2 text-sm text-soft">
                    <span className="mr-auto">
                      Showing {lab.rows.length} of {lab.counts[show].toLocaleString("en-IN")}.{show === "all" && lab.last && lab.rows.some((r) => r.mine) ? " The blue ones are what you just sent." : ""}
                    </span>
                    {lab.counts[show] > lab.rows.length && limit < 200 && (
                      <Button kind="quiet" onClick={() => setLimit(limit + ROWS)}>
                        Show {Math.min(ROWS, lab.counts[show] - lab.rows.length)} more
                      </Button>
                    )}
                    <Link href="/updates" className="flex min-h-11 items-center font-semibold text-blue-text underline underline-offset-2">
                      Search all updates
                    </Link>
                  </div>
                </>
              ) : !lab.counts.all ? (
                <Empty icon="box" tone="grey" title="Nothing sent yet" text="Run a test or send something, and each update shows up here with how far it got." />
              ) : (
                <Empty icon="search" tone="grey" title={show === "last" && !lab.last ? "Nothing sent by hand since the last test" : "None right now"}>
                  <Button onClick={() => setShow("all")}>Show all</Button>
                </Empty>
              )}
            </Card>
          </div>
        </div>
      </div>
    </>
  );
}

const LAB_COLUMNS = "sm:grid-cols-[minmax(0,1fr)_80px_76px_112px_104px]";

function Slip({ name, slip }: { name: string; slip: LabSlip }) {
  const [tone, icon, label] = SLIP[slip];
  return (
    <span className="flex items-center gap-1.5">
      <span className="text-sm text-soft sm:sr-only">{name}</span>
      <Chip tone={tone} icon={icon}>
        {label}
      </Chip>
    </span>
  );
}

const Arrow = ({ broken }: { broken: boolean }) => (
  <span className={`flex justify-center ${broken ? "text-red-text" : "text-green"}`}>
    <Icon name={broken ? "x" : "send"} size={22} weight={2.8} className={broken ? "" : "max-xl:rotate-90"} />
  </span>
);

/** Right after you send something, the numbers are about that. The total so far is kept to the side. */
function TestAppCard({ app, last, onMode, disabled }: { app: LabApp; last: LastSend | null; onMode: (m: Mode) => void; disabled: boolean }) {
  const down = app.mode === "down";
  const mine = last && !last.again ? last : null;
  const n: SendCounts | LabApp = mine ? (app.name === "Test store" ? mine.store : mine.email) : app;
  const a = { name: app.name, mode: app.mode, arrived: n.arrived, moving: n.moving, kept: n.kept, held: n.held };
  const parts: [number, string][] = [[a.arrived, "bg-green"], [a.moving, "bg-[#8fb2ef]"], [a.kept, "bg-amber"], [a.held, "bg-red"]];
  const words = [mine ? `${a.arrived} of ${mine.total} arrived` : `${a.arrived.toLocaleString("en-IN")} arrived`, a.kept ? `${a.kept} kept safe` : "", a.moving ? `${a.moving} on the way` : "", a.held ? `${a.held} held` : ""].filter(Boolean).join(", ");
  return (
    <div className={`rounded-lg px-3.5 pt-3 pb-3.5 ${down ? "border-2 border-red bg-[#fff8f6]" : "border border-line"}`}>
      <div className="mb-2 flex min-h-[26px] items-center justify-between gap-2">
        <span className="font-semibold whitespace-nowrap">{a.name}</span>
        {down ? <Chip tone="red" icon="x" solid>Down</Chip> : a.mode === "slow" ? <Chip tone="amber" icon="clock">Slow</Chip> : <Chip tone="green" icon="check">Working</Chip>}
      </div>
      <Seg label={`${a.name} behaviour`} value={a.mode} options={[["ok", "Working"], ["slow", "Slow"], ["down", "Down"]]} onPick={onMode} disabled={disabled} />
      <div aria-hidden="true" className="mt-2.5 mb-1.5 flex h-2 gap-0.5 overflow-hidden rounded-[4px] bg-ground">
        {parts.map(([n, colour]) => n > 0 && <span key={colour} className={`${colour} transition-[flex-grow] duration-300`} style={{ flex: `${n} 1 0` }} />)}
      </div>
      <p className="flex justify-between gap-2 text-sm text-soft">
        <span>{words}</span>
        {mine && app.arrived > a.arrived && <span className="whitespace-nowrap">{app.arrived.toLocaleString("en-IN")} in all</span>}
      </p>
    </div>
  );
}

function labBanner(lab: Lab, store: LabApp, email: LabApp, running: boolean, turn: (name: LabApp["name"], mode: Mode) => void, holdfastOn: () => void): BannerContent {
  const failed = lab.runs.filter((r) => r.passed === false).length;
  const passed = lab.runs.filter((r) => r.passed).length;
  const unless = <T,>(v: T) => (running ? undefined : v);
  const mine = !running && lab.last && lastSendBanner(lab.last, lab, store, email);
  if (mine) return { ...mine, actions: mine.turnOn && [{ label: mine.turnOn === "Holdfast" ? "Turn Holdfast back on" : `Turn ${mine.turnOn === "Test store" ? "the store" : "email"} back on`, onPress: () => (mine.turnOn === "Holdfast" ? holdfastOn() : turn(mine.turnOn!, "ok")) }] };
  if (!lab.receiverOn)
    return {
      tone: "red", loud: true, icon: "alert",
      title: lab.unsaved ? `Holdfast is off. ${updates(lab.unsaved)} never arrived.` : "Holdfast is off. Nothing can reach it.",
      text: "The sender still has its own list, so we can find them once we’re back.",
      actions: unless([{ label: "Turn Holdfast back on", onPress: holdfastOn }]),
    };
  if (lab.comparing) return { tone: "blue", icon: "search", title: "Holdfast is back. Finding what it missed.", text: "Comparing our list with the sender’s, ID by ID." };
  const down = store.mode === "down" ? store : email.mode === "down" ? email : null;
  if (down) {
    const other = down === store ? email : store;
    return {
      tone: "amber", loud: true, icon: "clock",
      title: `${down.name} is down. Nothing is lost.`,
      text: `${down.kept + down.moving ? `${down.kept + down.moving} kept safe.` : "Send something and watch where it goes."}${other.mode !== "down" && other.arrived ? ` ${other.name} has received ${other.arrived}.` : ""}`,
      actions: unless([{ label: `Turn ${down === store ? "the store" : "email"} back on`, onPress: () => turn(down.name, "ok") }]),
    };
  }
  const total = lab.saved + lab.missed;
  const left = store.kept + store.moving + email.kept + email.moving;
  if (left || lab.queued) {
    const slips = total * 2 + lab.queued * 2;
    return { tone: "blue", icon: "refresh", title: store.kept || email.kept ? "It’s back. Catching up by itself." : "Sending to both apps", text: `Store ${store.arrived} of ${total + lab.queued}, email ${email.arrived} of ${total + lab.queued}.`, progress: slips ? 1 - (left + lab.queued * 2) / slips : 0 };
  }
  if (running) return { tone: "blue", icon: "flask", title: "Running the test", text: "Each step below is really happening. You can watch it on Overview too." };
  if (failed) return { tone: "red", icon: "x", title: `${count(failed, "test")} did not pass`, text: "The reason is written under the test." };
  const openToday = [lab.missed ? `${lab.missed} waiting for your OK` : "", store.held + email.held ? `${store.held + email.held} held for you` : ""].filter(Boolean).join(" and ");
  if (passed === TESTS.length) return { tone: "green", icon: "check", title: "All 7 passed. Nothing was lost.", text: openToday ? `On Overview there are ${openToday}. That’s how it should be.` : "Now try your own: change a switch, then send something." };
  if (total) return { tone: "green", icon: "check", title: `${updates(total)} sent. Nothing lost.`, text: openToday ? `On Overview there are ${openToday}.` : lab.repeats ? `${count(lab.repeats, "repeat")} had an ID we already had, so we skipped ${lab.repeats === 1 ? "it" : "them"}.` : "Every one reached both apps." };
  return { tone: "grey", icon: "flask", title: "Pick a test and press Run", text: "Or break something yourself with the switches, then send updates and see what happens." };
}
