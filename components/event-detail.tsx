"use client";

import { useEffect, useRef, useState } from "react";
import { decide, getMissedBack, sendAgain } from "@/app/actions";
import { SOURCE_LABEL } from "@/lib/sources";
import type { Detail, HeldFor, Moment, Try, Went } from "@/lib/view";
import { StatusChip } from "./event-list";
import { copy, useAct, useSay } from "./live";
import { Button, Chip, Facts, Icon, Steps, TINT } from "./ui";
import { amount, clock, clockWithSeconds, dayOf, WHY } from "./words";

type Answer = { label: string; does: "send" | "leave" | "there" };
type Advice = { steps: string[]; answers: [Answer, Answer] };

function adviceFor(held: HeldFor, e: Detail, app: string): Advice {
  const what = e.orderNo ? `order ${e.orderNo}` : `the update for ${e.title}`;
  const first = e.title.split(" ")[0];
  switch (held) {
    case "unclear":
      return { steps: [`Look for ${what} in ${app}`, "Tell us whether it’s there"], answers: [{ label: "It’s there", does: "there" }, { label: "It’s missing, send it", does: "send" }] };
    case "paid_twice":
      return {
        steps: [`Keep one order if ${first} meant to buy once`, `Then refund this second payment in ${SOURCE_LABEL[e.source]}`],
        answers: [{ label: "Keep one", does: "leave" }, { label: "Send both", does: "send" }],
      };
    case "typed_by_hand":
      return { steps: [`Open that order in ${app}`, "Tell us if it’s the same one"], answers: [{ label: "Same order, don’t send", does: "leave" }, { label: "Different order, send it", does: "send" }] };
    case "refused":
    case "gave_up":
      return { steps: [`Read what ${app} answered, below`, `Fix it in ${app}, then send this again`], answers: [{ label: "Don’t send it", does: "leave" }, { label: "Send it again", does: "send" }] };
  }
}

export function Timeline({ items, now }: { items: (Omit<Moment, "at"> & { at: string | null })[]; now: string }) {
  return (
    <ol>
      {items.map((m, i) => (
        <li key={i} className="grid grid-cols-[26px_minmax(0,1fr)_auto] gap-x-3">
          <span className="flex flex-col items-center">
            <span className={`flex size-[26px] flex-none items-center justify-center rounded-full border ${TINT[m.tone]}`}>
              <Icon name={m.icon} size={15} weight={2} />
            </span>
            {i < items.length - 1 && <span className="min-h-1.5 w-0.5 flex-1 bg-line" />}
          </span>
          <span className="pt-0.5 pb-3.5">
            <span className="block font-semibold">{m.title}</span>
            {m.text && <span className="block text-sm text-soft [overflow-wrap:anywhere]">{m.text}</span>}
          </span>
          <span className="pt-[3px] text-right text-sm whitespace-nowrap text-soft">
            {m.at === null ? "" : Date.parse(now) - Date.parse(m.at) < 1500 ? "Now" : clock(m.at)}
            {m.at !== null && dayOf(m.at, now) && <span className="block">{dayOf(m.at, now)}</span>}</span>
        </li>
      ))}
    </ol>
  );
}

const SLIP: Record<Went["status"], ["green" | "amber" | "blue" | "red" | "grey", "check" | "box" | "send" | "alert" | "minus", string]> = {
  arrived: ["green", "check", "Arrived"],
  waiting: ["blue", "send", "On its way"],
  sending: ["blue", "send", "On its way"],
  held: ["red", "alert", "Held"],
  closed: ["grey", "minus", "Not sent"],
};

const isSend = (t: Try) => t.result !== "held" && t.result !== "person";
const TRY_WORD: Record<string, string> = { ok: "Accepted", down: "Failed", refused: "Said no", unclear: "No answer", skipped: "Asked first" };

function Tries({ tries: history }: { tries: Try[] }) {
  const tries = history.filter(isSend);
  const [all, setAll] = useState(false);
  const shown = all ? tries : tries.slice(-3);
  return (
    <div className="mt-2 overflow-hidden rounded-lg border border-line">
      <ul className="divide-y divide-line">
        {shown.map((t, i) => (
          <li key={i} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 px-3 py-2 text-sm">
            <span className="font-semibold">
              {TRY_WORD[t.result] ?? t.result}
              {t.status ? ` (${t.status})` : ""}
            </span>
            <span className="text-soft">
              {clockWithSeconds(t.at)}, {(t.ms / 1000).toFixed(t.ms < 95 ? 2 : 1)} s
            </span>
            {t.reply && <code className="col-span-2 mt-0.5 max-h-28 overflow-auto font-mono text-[13px] whitespace-pre-wrap text-soft [overflow-wrap:anywhere]">{t.reply}</code>}
          </li>
        ))}
      </ul>
      {tries.length > 3 && (
        <button type="button" onClick={() => setAll(!all)} className="min-h-11 w-full border-t border-line bg-head px-3 text-left text-sm font-semibold">
          {all ? "Show the last 3" : `Show all ${tries.length} tries`}
        </button>
      )}
    </div>
  );
}

export function EventDetail({ event: e, now, onClose, onChange }: { event: Detail; now: string; onClose: () => void; onChange: () => unknown }) {
  const { busy, act } = useAct(onChange);
  const say = useSay();
  const [raw, setRaw] = useState(false);
  const [sure, setSure] = useState<string | null>(null);
  const top = useRef<HTMLHeadingElement>(null);
  useEffect(() => top.current?.focus({ preventScroll: true }), [e.id]);

  const held = e.went.filter((w) => w.status === "held" && w.heldFor);
  const about = { order: "Order details", refund: "Refund details", stock: "What changed", address: "What changed", code: "What was pushed", other: "Details" }[e.kind];

  return (
    <article className="border-line bg-white lg:overflow-hidden lg:rounded-lg lg:border">
      <div className="border-b border-line px-[18px] py-4">
        <div className="flex min-h-8 items-center gap-2">
          <StatusChip status={e.status} solid={e.status === "missed" || e.status === "needs"} />
          <button type="button" aria-label="Close details" onClick={onClose} className="-my-2 -mr-2.5 ml-auto flex size-11 items-center justify-center">
            <Icon name="x" size={20} />
          </button>
        </div>
        <div className="mt-2.5 flex items-baseline justify-between gap-3.5 text-[22px] leading-tight font-bold">
          <h2 ref={top} tabIndex={-1} className="outline-none [overflow-wrap:anywhere]">
            {e.title}
          </h2>
          <span>{amount(e.amount, e.currency)}</span>
        </div>
        <p className="mt-1 text-soft [overflow-wrap:anywhere]">
          {e.subtitle}, from {SOURCE_LABEL[e.source]}
        </p>
        {e.status === "missed" && (
          <Button kind="main" icon="refresh" className="mt-3.5 w-full" disabled={!!busy} onClick={() => act("back", () => getMissedBack([e.id]))}>
            Get this one back
          </Button>
        )}
      </div>

      {held.map((w) => {
        const { steps, answers } = adviceFor(w.heldFor!, e, w.app);
        return (
          <div key={w.id} className="border-b border-line px-[18px] py-4">
            <div className="flex gap-2.5 rounded-lg border border-red-line bg-red-tint px-3.5 py-3 text-[#7d150c]">
              <Icon name="alert" size={20} className="mt-0.5" />
              <div>
                <strong className="block">{WHY[w.heldFor!]}</strong>
                {w.note}
              </div>
            </div>
            <h3 className="mt-4 mb-2">What to do</h3>
            <Steps items={steps} />
            <div className="mt-3.5 flex flex-wrap gap-2">
              {answers.map((a) => (
                <Button key={a.does} icon={a.does === "send" ? "send" : "check"} className="flex-auto" disabled={!!busy} onClick={() => act(w.id + a.does, () => decide(w.id, a.does))}>
                  {a.label}
                </Button>
              ))}
            </div>
          </div>
        );
      })}

      <div className="border-b border-line px-[18px] pt-4 pb-1">
        <h3 className="mb-3">What happened</h3>
        <Timeline items={e.story} now={now} />
      </div>

      {e.details.length > 0 && (
        <div className="border-b border-line px-[18px] py-3.5">
          <h3 className="mb-2.5">{about}</h3>
          <Facts items={e.details} />
        </div>
      )}

      <div className="grid gap-3.5 border-b border-line px-[18px] py-3.5">
        <h3>Where it went, and the reply</h3>
        {e.went.length === 0 && <p className="text-soft">{e.receivedAt ? "No apps were connected when it came in, so it wasn’t sent anywhere." : "Nowhere yet."}</p>}
        {e.went.map((w) => {
          const [tone, icon, label] = w.status === "waiting" && w.kept ? (["amber", "box", "Kept safe"] as const) : SLIP[w.status];
          const done = w.status === "arrived" || w.status === "closed";
          return (
            <div key={w.id}>
              <div className="flex min-h-[26px] items-center justify-between gap-3">
                <span className="font-semibold">{w.app}</span>
                <Chip tone={tone} icon={icon}>
                  {label}
                </Chip>
              </div>
              {w.tries.some(isSend) ? <Tries tries={w.tries} /> : <p className="text-sm text-soft">{w.appDown ? `Not tried yet, ${w.app} is down.` : w.status === "closed" ? "Never sent." : "Not tried yet."}</p>}
              {done &&
                (sure === w.id ? (
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <Button disabled={!!busy} onClick={async () => (await act("again", () => sendAgain([e.id], w.id)), setSure(null))}>
                      Yes, send it to {w.app} again
                    </Button>
                    <Button kind="quiet" onClick={() => setSure(null)}>
                      Cancel
                    </Button>
                  </div>
                ) : (
                  <Button kind="quiet" className="-ml-2" onClick={() => setSure(w.id)}>
                    {w.status === "closed" ? "Send it after all" : "Send it again"}
                  </Button>
                ))}
            </div>
          );
        })}
      </div>

      <div className="px-[18px] pt-1 pb-3">
        <button type="button" onClick={() => setRaw(!raw)} aria-expanded={raw} className="flex min-h-11 items-center gap-1 font-semibold">
          {raw ? "Hide" : "Show"} the original message
          <Icon name="fold" className={raw ? "rotate-180" : ""} />
        </button>
        {raw && (
          <div className="mb-1.5">
            <Facts items={[["ID", e.externalId], ["Type", e.type]]} />
            <pre tabIndex={0} className="mt-2.5 max-h-[420px] overflow-auto rounded-lg border border-line bg-head p-3 font-mono text-[13px] leading-[1.55] whitespace-pre-wrap [overflow-wrap:anywhere]">
              {pretty(e.raw)}
            </pre>
            <Button kind="quiet" icon="copy" className="-ml-2" onClick={() => copy(e.raw, say, "Copied the original message.")}>
              Copy it
            </Button>
          </div>
        )}
      </div>
    </article>
  );
}

function pretty(raw: string) {
  try {
    return JSON.stringify(JSON.parse(raw), null, 2);
  } catch {
    return raw;
  }
}
