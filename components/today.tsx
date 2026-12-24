"use client";

import Link from "next/link";
import { useDeferredValue, useRef, useState } from "react";
import { checkNow, getMissedBack, gotIt, switchHoldfast } from "@/app/actions";
import { SOURCE_LABEL, SOURCES, type SourceName } from "@/lib/sources";
import type { News } from "@/lib/news";
import type { Days, Detail, Tab, Today as TodayData } from "@/lib/view";
import { Banner, ResultPair } from "./banner";
import { EventDetail } from "./event-detail";
import { EventList } from "./event-list";
import { copy, useAct, useLive, useNews, useReady, useSay } from "./live";
import { AskFirst, Health, HowWeKnow, NoDuplicates, OutageCard, PastOutages, Report } from "./outage-panels";
import { RouteStrip } from "./route-strip";
import { PageHead } from "./shell";
import { SidePanel, useOpenEvent } from "./side-panel";
import { Skeleton } from "./skeleton";
import { bannerFor, type Does } from "./today-banner";
import { Button, Empty, FIELD, Icon } from "./ui";
import { between, clock, PERIOD, today as dayAndTime, updates, wasDown, worth } from "./words";

const TAB_LABEL: Record<Tab, string> = { needs: "Needs you", missed: "Missed", waiting: "Kept safe", recovered: "Recovered", ok: "On time", closed: "Closed", all: "All" };
const NOTHING: Record<Tab, [string, string]> = {
  needs: ["Nothing needs you", "If something needs a decision from you, it shows up here first."],
  missed: ["Nothing was missed", "We compare our list with the senders’, and show anything that never arrived here."],
  waiting: ["Nothing is waiting", "Updates wait here only while an app is down."],
  recovered: ["Nothing had to be recovered", "Updates we kept safe or got back show up here."],
  ok: ["Nothing yet", "Updates that go straight through show up here."],
  closed: ["Nothing closed", "Updates you decide not to send show up here."],
  all: ["Nothing yet", ""],
};

export function Today({ first }: { first: TodayData }) {
  const [tab, setTab] = useState<Tab | null>(null);
  const [typed, setTyped] = useState("");
  const [source, setSource] = useState<SourceName | "">("");
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [days, setDays] = useState<Days | null>(null);
  const [past, setPast] = useState<string | null>(null);
  const side = useRef<HTMLDivElement>(null);
  const { id, open, close } = useOpenEvent();
  const q = useDeferredValue(typed);
  const ready = useReady();
  const say = useSay();

  const query = new URLSearchParams();
  if (tab) query.set("tab", tab);
  if (q.trim()) query.set("q", q.trim());
  if (source) query.set("source", source);
  if (id) query.set("event", id);
  if (days !== null) query.set("days", String(days));
  if (past) query.set("outage", past);
  const { data, lostAt, refresh } = useLive<{ today: TodayData; event: Detail | null; news?: News | null }>(`/api/today?${query}`, 2_000, { today: first, event: null });
  const { busy, act } = useAct(refresh);
  useNews(data?.news);
  if (!ready || !data) return <Skeleton title="Overview" />;

  const { today: t, event } = data;
  const shownEvent = id && event?.id === id ? event : null;
  const { outage, counts } = t;
  const banner = bannerFor(t);
  const settled = t.receiverOn && !t.comparing && !counts.missed && !t.apps.some((a) => a.state === "down");
  const split = settled && !!outage?.finishedAt && t.away.recovered > 0 && counts.needs > 0;
  const isEmpty = !t.everReceived;
  // An older one that someone opened from the list, or else the one that matters now.
  const shown = past ? t.picked : outage;
  const goTo = (next: Tab) => {
    setTab(next);
    setPicked(new Set());
  };

  const openNeeds = () => {
    goTo("needs");
    if (t.firstNeeds) open(t.firstNeeds);
  };

  const press: Record<Does, () => void> = {
    getBack: () => act("getBack", () => getMissedBack()),
    checkNow: () => act("checkNow", checkNow),
    turnOn: () => act("turnOn", async () => ((await switchHoldfast(true)).ok ? { ok: true, text: "Holdfast is back on." } : { ok: false, text: "A test is using the switches. Stop it on Try it out first." })),
    showNeeds: openNeeds,
    gotIt: () => act("gotIt", gotIt),
    copyNote: () => {
      const down = t.apps.filter((a) => a.state === "down");
      const text = down.map((a) => `${a.name} has been down since ${clock(a.downSince ?? t.now)} (${between(a.downSince ?? t.now, t.now)}). ${a.problem ?? ""}. ${updates(a.waiting)} kept safe, and will be sent when it’s back.`.replace(" . ", " ")).join("\n");
      void copy(text, say, "Copied. Paste it into your team chat.");
    },
  };

  const tabs: [Tab, string][] = [
    ["needs", "bg-red text-white"],
    ["missed", "bg-red text-white"],
    ["waiting", "bg-amber-tint text-amber-text"],
    ["recovered", "bg-green-tint text-green-text"],
    ["ok", "bg-green-tint text-green-text"],
    ...(counts.closed ? ([["closed", "bg-grey-tint text-grey-text"]] as [Tab, string][]) : []),
    ["all", "bg-grey-tint text-grey-text"],
  ];
  const canPick = t.tab === "missed" && counts.missed > 0;
  const stillPicked = t.rows.filter((r) => picked.has(r.id)).map((r) => r.id);
  const filtered = !!q.trim() || !!source;

  return (
    <>
      <PageHead title="Overview" note={dayAndTime(t.now)} lostAt={lostAt}>
        {!isEmpty && (
          <label className="flex items-center gap-2 sm:ml-auto">
            <span className="text-soft">Show</span>
            <select value={t.days} onChange={(e) => setDays(Number(e.target.value) as Days)} className={`${FIELD} w-auto px-2.5 font-semibold`}>
              {([1, 7, 30, 0] as const).map((d) => (
                <option key={d} value={d}>
                  {PERIOD[d]}
                </option>
              ))}
            </select>
          </label>
        )}
      </PageHead>
      <div className="grid gap-3 sm:gap-[18px]">
        {split ? (
          <ResultPair
            recovered={t.away.recovered}
            recoveredText={t.away.outages > 1 ? `From ${t.away.outages} outages, all over now. Your apps have them.` : outage.who ? `${wasDown(outage, t.now)} We sent these when it came back.` : "We got these back from the senders, and your apps have them now."}
            needs={counts.needs}
            needsText={`${t.worth.needs.orders ? `${t.worth.needs.orders === 1 ? "A paid order" : "Paid orders"}${worth(t.worth.needs)}. ` : ""}Held so nothing is created twice.`}
            onRecovered={() => goTo("recovered")}
            onNeeds={openNeeds}
          />
        ) : (
          <Banner {...banner} actions={banner.does?.map((d) => ({ label: d.label, second: d.second, busy: busy === d.what, onPress: press[d.what] }))} />
        )}

        {isEmpty ? (
          <FirstUse today={t} />
        ) : (
          <>
            <RouteStrip today={t} />
            <div className="grid items-start gap-3 sm:gap-[18px] lg:grid-cols-[minmax(0,1fr)_minmax(340px,384px)]">
              <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-3 sm:gap-[18px]">
                <section aria-label="Updates" className="overflow-hidden rounded-lg border border-line bg-white">
                  <div className="flex [scrollbar-width:none] overflow-x-auto border-b border-line px-1.5">
                    {tabs.map(([key, look]) => (
                      <button
                        key={key}
                        type="button"
                        aria-pressed={t.tab === key}
                        onClick={() => goTo(key)}
                        className={`flex min-h-[46px] flex-none items-center gap-1.5 px-2.5 whitespace-nowrap -outline-offset-2 ${t.tab === key ? "font-bold shadow-[inset_0_-3px_0_var(--color-navy)]" : "font-medium text-soft hover:text-ink"}`}
                      >
                        {TAB_LABEL[key]}
                        <span className={`min-w-6 rounded-[5px] px-[7px] py-px text-center text-xs font-bold ${counts[key] ? look : "bg-grey-tint text-soft"}`}>{counts[key].toLocaleString("en-IN")}</span>
                      </button>
                    ))}
                  </div>
                  <Filters typed={typed} onType={setTyped} source={source} onSource={setSource} />
                  {canPick && stillPicked.length > 0 && (
                    <div className="flex flex-wrap items-center gap-2 border-b border-line bg-pick px-4 py-2">
                      <span className="mr-auto font-semibold">{stillPicked.length} selected</span>
                      <Button kind="quiet" onClick={() => setPicked(new Set())}>
                        Clear
                      </Button>
                      <Button kind="main" icon="refresh" disabled={!!busy} onClick={async () => (await act("picked", () => getMissedBack(stillPicked))) && setPicked(new Set())}>
                        Get {stillPicked.length} back
                      </Button>
                    </div>
                  )}
                  {t.rows.length ? (
                    <EventList
                      rows={t.rows}
                      now={t.now}
                      openId={id}
                      onOpen={open}
                      picked={canPick ? picked : undefined}
                      onPick={(ids, on) => setPicked((old) => (on ? new Set([...old, ...ids]) : new Set([...old].filter((x) => !ids.includes(x)))))}
                    />
                  ) : filtered ? (
                    <Empty icon="search" tone="grey" title="No updates match your search">
                      <Button onClick={() => (setTyped(""), setSource(""))}>Clear search</Button>
                    </Empty>
                  ) : (
                    <Empty title={NOTHING[t.tab][0]} text={NOTHING[t.tab][1]} />
                  )}
                  {!filtered && counts[t.tab] > t.rows.length && (
                    <p className="border-t border-line px-4 py-3 text-sm text-soft">
                      Showing {t.rows.length} of {counts[t.tab].toLocaleString("en-IN")}.{" "}
                      <Link href="/updates" className="font-semibold text-blue-text underline underline-offset-2">
                        See all updates
                      </Link>
                    </p>
                  )}
                </section>
                {shown && <Health today={t} wide />}
              </div>
              <div ref={side} className="grid min-w-0 scroll-mt-3 grid-cols-[minmax(0,1fr)] gap-3 sm:gap-[18px]">
                <SidePanel open={!!id} label="Update details">
                  {shownEvent ? <EventDetail event={shownEvent} now={t.now} onClose={close} onChange={refresh} /> : <DetailWaiting gone={data.event === null && event === null} onClose={close} />}
                </SidePanel>
                {!id && shown && (
                  <>
                    <Report today={t} outage={shown} />
                    <OutageCard today={t} outage={shown} />
                    {!shown.who && !t.comparing && (
                      <>
                        <HowWeKnow outage={shown} />
                        <NoDuplicates />
                        <AskFirst minutes={t.askAfterMinutes} onSaved={refresh} />
                      </>
                    )}
                  </>
                )}
                {!id && !shown && <Health today={t} />}
                {!id && (
                  <PastOutages
                    today={t}
                    openId={shown?.id}
                    onOpen={(next) => {
                      setPast(next);
                      if (next) side.current?.scrollIntoView({ block: "start", behavior: "smooth" });
                    }}
                  />
                )}
              </div>
            </div>
          </>
        )}
      </div>
    </>
  );
}

export function Filters({ typed, onType, source, onSource, children }: { typed: string; onType: (v: string) => void; source: SourceName | ""; onSource: (v: SourceName | "") => void; children?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap gap-2 border-b border-line px-3 py-2.5">
      <label className="relative flex-[1_1_100%] sm:flex-[1_1_200px]">
        <Icon name="search" className="absolute top-[13px] left-3 text-soft" />
        <input type="search" value={typed} onChange={(e) => onType(e.target.value)} aria-label="Search updates" placeholder="Name, email or order number" className={`${FIELD} pl-[38px]`} />
      </label>
      {children}
      <select aria-label="Sent by" value={source} onChange={(e) => onSource(e.target.value as SourceName | "")} className={`${FIELD} flex-1 px-2.5 sm:w-auto sm:flex-none`}>
        <option value="">All senders</option>
        {SOURCES.map((s) => (
          <option key={s} value={s}>
            {SOURCE_LABEL[s]}
          </option>
        ))}
      </select>
    </div>
  );
}

export function DetailWaiting({ onClose }: { gone?: boolean; onClose: () => void }) {
  return (
    <div className="bg-white p-[18px] lg:rounded-lg lg:border lg:border-line">
      <div className="flex items-center justify-between">
        <span className="text-soft">Opening the update. If it was cleared, there’s nothing to show.</span>
        <button type="button" aria-label="Close details" onClick={onClose} className="flex size-11 flex-none items-center justify-center">
          <Icon name="x" size={20} />
        </button>
      </div>
    </div>
  );
}

function FirstUse({ today: t }: { today: TodayData }) {
  return (
    <div className="grid gap-3 sm:gap-[18px] lg:grid-cols-2">
      <section className="flex flex-col items-start gap-3 rounded-lg border border-line bg-white p-[18px]">
        <h2 className="text-lg">See it work first</h2>
        <p className="text-soft">Break a test store on purpose, send it orders, and watch every one get through. The people and orders are made up.</p>
        <Link href="/try" className="mt-auto inline-flex min-h-11 items-center gap-2 rounded-md bg-navy px-4 font-bold text-white hover:bg-[#28405f]">
          <Icon name="flask" />
          Go to Try it out
        </Link>
      </section>
      <section className="flex flex-col items-start gap-3 rounded-lg border border-line bg-white p-[18px]">
        <h2 className="text-lg">Connect the real thing</h2>
        <p className="text-soft">
          Give Stripe, Shopify and GitHub your Holdfast address instead of your store’s. We save each update, then pass it to every app you add. {t.apps.length === 2 ? "Two test apps are already there." : ""}
        </p>
        <Link href="/connections" className="mt-auto inline-flex min-h-11 items-center gap-2 rounded-md border border-edge bg-white px-4 font-semibold hover:bg-head">
          <Icon name="plug" />
          Go to Connections
        </Link>
      </section>
    </div>
  );
}
