"use client";

import { useEffect, useState } from "react";
import { saveAskAfter } from "@/app/actions";
import type { ReportFacts } from "@/lib/report";
import { SOURCE_LABEL } from "@/lib/sources";
import type { OutageView, Slot, Today } from "@/lib/view";
import { Timeline } from "./event-detail";
import { copy, useAct, useSay } from "./live";
import { NAMES_PEOPLE, type Team, TEAMS, writeReport } from "./team-report";
import { Button, Card, Chip, Facts, FIELD, Icon, Steps } from "./ui";
import { clockWithSeconds, dayOf, lasting, PERIOD, updates, when } from "./words";

export function OutageCard({ today: t, outage: o }: { today: Today; outage: OutageView }) {
  const app = t.apps.find((a) => a.name === o.who);
  const who = o.who ?? "Holdfast";
  const open = !o.endedAt;
  const { tally } = o;
  const wait = app?.nextCheckAt ? Math.max(0, Math.round((Date.parse(app.nextCheckAt) - Date.parse(t.now)) / 1000)) : 0;
  const items: Parameters<typeof Timeline>[0]["items"] = [{ at: o.startedAt, title: `${who} stopped ${o.who ? "answering" : ""}`.trim(), text: open ? (app?.problem ?? undefined) : undefined, tone: "red", icon: "x" }];
  if (o.who) items.push({ at: o.startedAt, title: "We stopped sending", text: "So it isn’t hit with hundreds of tries.", tone: "amber", icon: "box" });
  if (o.times > 1) items.push({ at: o.startedAt, title: `Came back and dropped again${o.times > 2 ? `, ${o.times - 1} times` : ""}`, text: "Close together, so we count it as one outage.", tone: "amber", icon: "refresh" });
  if (o.remindedAt) items.push({ at: o.remindedAt, title: "Still down after 15 minutes", text: "We told you again.", tone: "red", icon: "alert" });
  if (open && o.who) items.push({ at: null, title: wait ? `Checking again in ${wait} s` : "Checking now", text: app?.checks ? `Checked ${app.checks} ${app.checks === 1 ? "time" : "times"} so far.` : undefined, tone: "grey", icon: "clock" });
  if (o.endedAt) {
    items.push({ at: o.endedAt, title: `${who} came back`, tone: "green", icon: "check" });
    if (!o.who && !t.comparing && tally.total) items.push({ at: o.endedAt, title: "Compared lists with the senders", text: `${updates(tally.total)} never reached us.`, tone: "amber", icon: "search" });
    if (o.finishedAt) items.push({ at: o.finishedAt, title: tally.total ? `${tally.back} recovered${tally.needs ? `, ${tally.needs} held` : ""}${tally.closed ? `, ${tally.closed} left out` : ""}` : "Nothing was missed", text: tally.total ? "Paid orders went first." : undefined, tone: "green", icon: "check" });
    else if (t.counts.missed && !o.who) items.push({ at: null, title: "Waiting for your OK", tone: "grey", icon: "clock" });
    else if (tally.left) items.push({ at: null, title: "Sending what was held up", text: "A few at a time, so it isn’t overloaded.", tone: "blue", icon: "send" });
  }
  return (
    <Card title={`What happened to ${who}`} aside={open ? <Chip tone="red" icon="x">Down for {lasting(o.downSeconds * 1000)}</Chip> : <Chip tone="green" icon="check">Working</Chip>}>
      <div className="px-[18px] pt-4 pb-1">
        <Timeline items={items} now={t.now} />
      </div>
    </Card>
  );
}

/** The extra we chose to build. After an outage every team asks "what happened?", and each needs a different answer. */
export function Report({ today: t, outage: o }: { today: Today; outage: OutageView }) {
  const say = useSay();
  const [team, setTeam] = useState<Team>("everyone");
  const [facts, setFacts] = useState<{ key: string; facts: ReportFacts } | null>(null);
  const [failed, setFailed] = useState(false);
  const over = !!o.endedAt && !!o.finishedAt && o.tally.total > 0;
  // Asked for again only when a decision changes what the report says.
  const key = `${o.id} ${o.tally.back} ${o.tally.needs} ${o.tally.closed}`;
  const wanted = over && team !== "everyone";
  useEffect(() => {
    if (!wanted) return;
    const stop = new AbortController();
    fetch(`/api/report?outage=${o.id}`, { cache: "no-store", signal: stop.signal })
      .then(async (reply) => {
        if (!reply.ok) throw new Error(String(reply.status));
        setFacts({ key, facts: (await reply.json()) as ReportFacts });
        setFailed(false);
      })
      .catch(() => !stop.signal.aborted && setFailed(true));
    return () => stop.abort();
  }, [wanted, key, o.id]);
  if (!over) return null;

  const { total, back, needs, closed } = o.tally;
  const short = Date.parse(o.endedAt!) - Date.parse(o.startedAt) < 10 * 60_000;
  const ready = team === "everyone" || facts?.key === key;
  const text = ready ? writeReport(team, o, facts?.facts ?? null, t.now) : "";
  const label = TEAMS.find(([k]) => k === team)![1];
  return (
    <Card title="Outage report">
      <div className="grid grid-cols-[minmax(0,1fr)] gap-4 px-[18px] py-3.5">
        <Facts
          wide
          items={[
            ["Down for", `${lasting(o.downSeconds * 1000)}${o.times > 1 ? `, in ${o.times} drops` : ""}`],
            ["When", short ? `${dayOf(o.startedAt, t.now) ? `${dayOf(o.startedAt, t.now)}, ` : ""}${clockWithSeconds(o.startedAt)} to ${clockWithSeconds(o.endedAt!)}` : `${when(o.startedAt, t.now)} to ${when(o.endedAt!, t.now)}`],
            [o.who ? "Kept safe" : "Missed", updates(total)],
            ["Recovered", updates(back)],
            ...(needs ? [["Held for you", updates(needs)] as [string, string]] : []),
            ...(closed ? [["Left out", `${updates(closed)}, by you`] as [string, string]] : []),
            ...(o.longestWaitSeconds ? [["Longest wait", `${lasting(o.longestWaitSeconds * 1000)}${o.longestWaitSeconds > o.downSeconds ? ", with catching up" : ""}`] as [string, string]] : []),
            ["Lost", String(total - back - needs - closed)],
          ]}
        />
        <div className="grid grid-cols-[minmax(0,1fr)] gap-2.5 border-t border-line pt-3.5">
          <label className="grid gap-1.5">
            <span className="font-bold">Tell a team</span>
            <select value={team} onChange={(e) => setTeam(e.target.value as Team)} className={`${FIELD} px-2.5`}>
              {TEAMS.map(([k, name]) => (
                <option key={k} value={k}>
                  {name}
                </option>
              ))}
            </select>
          </label>
          <div role="region" aria-label={`What ${label} will read`} tabIndex={0} className="max-h-64 min-h-20 overflow-y-auto rounded-md border border-line bg-head px-3 py-2.5 text-sm [overflow-wrap:anywhere] whitespace-pre-wrap">
            {ready ? text : failed ? "We couldn’t load this one. Pick another team, then try again." : "Writing it…"}
          </div>
          {NAMES_PEOPLE.includes(team) && (
            <p className="flex gap-1.5 text-sm text-soft">
              <Icon name="alert" size={16} className="mt-0.5 flex-none" />
              May name customers. Send it only to this team.
            </p>
          )}
          <Button icon="copy" disabled={!ready} onClick={() => copy(text, say, team === "everyone" ? "Copied. Paste it into your team chat." : `Copied. Paste it to ${label}.`)}>
            {team === "everyone" ? "Copy for everyone" : `Copy for ${label}`}
          </Button>
        </div>
      </div>
    </Card>
  );
}

export function HowWeKnow({ outage: o }: { outage: OutageView }) {
  if (!o.bySource.length) return null;
  const grid = "grid grid-cols-[minmax(0,1fr)_72px_88px] items-center gap-x-2 px-[18px]";
  return (
    <Card title="How we know">
      <p className="px-[18px] py-3 text-soft">When Holdfast came back, we asked each sender what it had sent, and matched every update by its ID.</p>
      <div className={`${grid} min-h-10 border-y border-line bg-head text-sm font-semibold text-soft`}>
        <span>Sender</span>
        <span className="text-right">Missed</span>
        <span className="text-right">Recovered</span>
      </div>
      {o.bySource.map((s) => (
        <div key={s.source} className={`${grid} min-h-[42px] border-b border-line last:border-b-0`}>
          <span className="font-semibold">{SOURCE_LABEL[s.source]}</span>
          <span className="text-right">{s.total}</span>
          <span className={`text-right font-bold ${s.back === s.total ? "text-green-text" : "text-soft"}`}>{s.back}</span>
        </div>
      ))}
    </Card>
  );
}

export function NoDuplicates() {
  const line = (title: string, text: string) => (
    <>
      <strong className="block">{title}</strong>
      <span className="text-soft">{text}</span>
    </>
  );
  return (
    <Card title="How we avoid duplicates">
      <div className="px-[18px] py-3.5">
        <Steps
          items={[
            line("Same message twice?", "Its ID is already on our list, so we skip it."),
            line("Order already in the store?", "We ask the store first, and skip it if it’s there."),
            line("Paid twice, or typed in by hand?", "If the customer and amount match, we hold it and ask you."),
          ]}
        />
      </div>
    </Card>
  );
}

/** Every outage stays findable, so a question on Monday about Friday night still has an answer. */
export function PastOutages({ today: t, openId, onOpen }: { today: Today; openId?: string; onOpen: (id: string | null) => void }) {
  const [all, setAll] = useState(false);
  if (!t.past.length) return null;
  const shown = all ? t.past : t.past.slice(0, 5);
  return (
    <Card title="Outages" aside="Newest first">
      <ul>
        {shown.map((o) => {
          const on = openId === o.id;
          const what = !o.endedAt ? "Still down" : o.total ? `${o.back.toLocaleString("en-IN")} recovered${o.needs ? `, ${o.needs} held` : ""}` : "Nothing held up";
          return (
            <li key={o.id} className="border-b border-line last:border-b-0">
              <button type="button" aria-expanded={on} onClick={() => onOpen(on ? null : o.id)} className={`flex min-h-[58px] w-full items-center gap-3 px-[18px] py-2 text-left -outline-offset-2 ${on ? "bg-pick" : "hover:bg-head"}`}>
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold">
                    {o.who ?? "Holdfast"}, {lasting(o.downSeconds * 1000)}
                  </span>
                  <span className="block text-sm text-soft">
                    {when(o.startedAt, t.now)}. {what}.
                  </span>
                </span>
                {!o.endedAt ? <Chip tone="red" icon="x">Down</Chip> : o.isNew ? <Chip tone="blue" icon="alert">New</Chip> : null}
                <Icon name="next" className="text-soft" />
              </button>
            </li>
          );
        })}
      </ul>
      {t.past.length > 5 && (
        <button type="button" onClick={() => setAll(!all)} className="min-h-11 w-full border-t border-line bg-head px-[18px] text-left text-sm font-semibold">
          {all ? "Show the last 5" : `Show all ${t.past.length === 20 ? "of the last 20" : t.past.length}`}
        </button>
      )}
    </Card>
  );
}

export const ASK_AFTER: [number, string][] = [[30, "30 minutes"], [60, "1 hour"], [240, "4 hours"], [0, "Always ask me"]];

export function AskFirst({ minutes, onSaved, bare }: { minutes: number; onSaved?: () => unknown; bare?: boolean }) {
  const [value, setValue] = useState(minutes);
  const { busy, act } = useAct(onSaved);
  const body = (
    <>
      <label className="block">
        <span className="block font-bold">Ask me first if Holdfast was down for more than</span>
        <select
          className={`${FIELD} mt-2 px-2.5`}
          value={value}
          disabled={!!busy}
          onChange={async (e) => {
            const next = Number(e.target.value);
            setValue(next);
            if (!(await act("ask", () => saveAskAfter(next)))) setValue(value);
          }}
        >
          {ASK_AFTER.map(([m, label]) => (
            <option key={m} value={m}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <p className="mt-2 text-sm text-soft">{value ? "For anything shorter, we get missed updates back by ourselves." : "We find what was missed, then wait for you every time."}</p>
    </>
  );
  return bare ? body : <Card className="px-[18px] py-3.5">{body}</Card>;
}

const BAR: Record<Slot, string> = { none: "bg-[#dde2e8]", ok: "bg-green", slow: "bg-amber", down: "bg-red" };

export function Health({ today: t, wide }: { today: Today; wide?: boolean }) {
  return (
    <Card title={PERIOD[t.days || 30]} aside={`Each bar is ${lasting(((t.days || 30) * 86_400_000) / 48)}`}>
      <div className={`grid gap-x-7 px-[18px] pt-1 pb-2 ${wide ? "md:grid-cols-2" : ""}`}>
        {t.health.map((h) => {
          const app = t.apps.find((a) => a.name === h.name);
          const isDown = app ? app.state === "down" : !t.receiverOn;
          const times = (s: Slot) => h.slots.filter((x) => x === s).length;
          const past = h.downSeconds ? `Down for ${lasting(h.downSeconds * 1000)} in all` : times("slow") ? "Slow at times" : "";
          const note = isDown ? `Down since ${when(app?.downSince ?? t.now, t.now)}` : past || (times("ok") ? (app?.typicalMs ? `Usually answers in ${(app.typicalMs / 1000).toFixed(app.typicalMs < 95 ? 2 : 1)} s` : "No problems") : "Nothing sent yet");
          return (
            <div key={h.name} className="py-2.5">
              <div className="flex items-center justify-between">
                <span className="font-semibold">{h.name}</span>
                {isDown ? <Chip tone="red" icon="x">{app ? "Down" : "Off"}</Chip> : app?.catchingUp ? <Chip tone="blue" icon="send">Catching up</Chip> : <Chip tone="green" icon="check">Working</Chip>}
              </div>
              <div role="img" aria-label={`${h.name}, ${PERIOD[t.days || 30].toLowerCase()}: ${note}`} className="mt-2 mb-1.5 flex gap-px">
                {h.slots.map((s, i) => (
                  <span key={i} className={`h-6 flex-1 rounded-[2px] ${BAR[s]}`} />
                ))}
              </div>
              <span className="text-sm text-soft">{note}</span>
            </div>
          );
        })}
      </div>
      <p className="flex flex-wrap gap-x-4 gap-y-1 border-t border-line px-[18px] py-2.5 text-xs text-soft">
        {([["ok", "Working"], ["slow", "Slow"], ["down", "Down"], ["none", "Nothing sent"]] as const).map(([s, label]) => (
          <span key={s} className="inline-flex items-center gap-1.5">
            <span className={`size-2.5 rounded-[2px] ${BAR[s]}`} />
            {label}
          </span>
        ))}
      </p>
    </Card>
  );
}
