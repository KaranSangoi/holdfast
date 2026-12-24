import type { Tally } from "@/engine/outages";
import { tallyOutage } from "@/engine/outages";
import { pool, row, rows } from "./db";
import type { Kind } from "./read-message";
import { SOURCE_LABEL, SOURCES, type SourceName } from "./sources";
import type { Workspace } from "./workspace";

/* Everything the screens show, read in one place. Dates travel as ISO text. */

export type Status = "missed" | "moving" | "kept" | "needs" | "recovered" | "ok" | "closed";
export type Tab = "needs" | "missed" | "waiting" | "recovered" | "ok" | "closed" | "all";
export const TABS: Tab[] = ["needs", "missed", "waiting", "recovered", "ok", "closed", "all"];

const IN_TAB: Record<Tab, Status[]> = {
  needs: ["needs"],
  missed: ["missed"],
  waiting: ["kept", "moving"],
  recovered: ["recovered"],
  ok: ["ok"],
  closed: ["closed"],
  all: ["needs", "missed", "kept", "moving", "recovered", "ok", "closed"],
};
const OPEN: Status[] = ["needs", "missed", "kept", "moving"];

export type Row = {
  id: string;
  status: Status;
  kind: Kind;
  title: string;
  subtitle: string;
  source: SourceName;
  amount: number | null;
  currency: string | null;
  sentAt: string;
  receivedAt: string | null;
  heldFor: HeldFor | null;
};
export type HeldFor = "unclear" | "paid_twice" | "typed_by_hand" | "refused" | "gave_up";

export type AppView = {
  id: string;
  name: string;
  state: "ok" | "down";
  catchingUp: boolean;
  downSince: string | null;
  problem: string | null;
  checks: number;
  nextCheckAt: string | null;
  waiting: number;
  typicalMs: number | null;
};

export type OutageView = {
  id: string;
  who: string | null; // null means Holdfast itself
  startedAt: string;
  endedAt: string | null;
  finishedAt: string | null;
  remindedAt: string | null;
  tally: Tally;
  bySource: { source: SourceName; total: number; back: number }[];
  longestWaitSeconds: number | null;
  times: number; // how many times it dropped before it was over
  downSeconds: number;
};

export type PastOutage = { id: string; who: string | null; startedAt: string; endedAt: string | null; downSeconds: number; total: number; back: number; needs: number; isNew: boolean };

/** How many days back the page looks. 0 means everything. */
export type Days = 1 | 7 | 30 | 0;
export const DAYS: Days[] = [1, 7, 30, 0];

export type Health = { name: string; slots: Slot[]; downSeconds: number };
export type Slot = "none" | "ok" | "slow" | "down";

export type Today = {
  now: string;
  days: Days;
  receiverOn: boolean;
  comparing: boolean;
  comparedAt: string | null;
  askAfterMinutes: number;
  counts: Record<Tab, number>;
  worth: { needs: Worth; missed: Worth };
  tab: Tab;
  rows: Row[];
  sent: Record<SourceName, number>;
  lastReceivedAt: string | null;
  firstNeeds: string | null;
  everReceived: boolean;
  apps: AppView[];
  outage: OutageView | null; // the one that matters now
  picked: OutageView | null; // an older one someone opened
  past: PastOutage[];
  away: { outages: number; recovered: number }; // over, but nobody has said they saw it
  health: Health[];
};
export type Worth = { orders: number; amount: number | null; currency: string | null };

/** Postgres gives us dates, the browser gets text. Doing it here means both see the same thing. */
const asText = <T>(value: unknown) => JSON.parse(JSON.stringify(value)) as T;
const iso = (d: Date | null) => d?.toISOString() ?? null;
const since = (param: string) => `(${param}::int = 0 or coalesce(received_at, missed_at) > now() - make_interval(days => ${param}::int))`;

const ROW = `e.id, e.status, e.kind, e.title, e.subtitle, e.source, e.amount, e.currency, e.sent_at as "sentAt", e.received_at as "receivedAt",
  (select d.held_for from deliveries d where d.event_id = e.id and d.status = 'held' order by d.created_at limit 1) as "heldFor"`;

export async function listEvents(workspaceId: string, filter: { statuses: Status[]; source?: SourceName; q?: string; days?: Days; limit: number }): Promise<Row[]> {
  const q = filter.q?.trim() ? `%${filter.q.trim().slice(0, 100).replace(/[\\%_]/g, "\\$&")}%` : null;
  return rows<Row>(
    `select ${ROW} from events e
     where e.workspace_id = $1 and e.status = any($2) and ($3::text is null or e.source = $3)
       and ($4::text is null or e.title ilike $4 or e.subtitle ilike $4 or e.external_id ilike $4 or e.email ilike $4)
       and (e.status = any($6) or ${since("$5")})
     order by ${filter.days !== undefined ? "case when e.status in ('needs', 'missed') then 0 else 1 end, " : ""}
${filter.statuses.some((s) => s === "missed" || s === "kept") && filter.statuses.length < 3 ? "case when e.kind = 'order' then 0 else 1 end, " : ""}e.sent_at desc, e.seq desc
     limit $7`,
    [workspaceId, filter.statuses, filter.source ?? null, q, filter.days ?? 0, OPEN, filter.limit],
  );
}

export async function readToday(w: Workspace, ask: { tab?: Tab; source?: SourceName; q?: string; days?: Days; outage?: string }): Promise<Today> {
  const days = ask.days ?? (await daysNeeded(w.id));
  const [byStatus, bySource, last, apps, outage, picked, past, away] = await Promise.all([
    rows<{ status: Status; n: number; orders: number; amount: number | null; currency: string | null }>(
      `select status, count(*) n, count(*) filter (where kind = 'order') orders,
         case when count(distinct currency) filter (where kind = 'order') = 1 then sum(amount) filter (where kind = 'order') end amount,
         min(currency) filter (where kind = 'order') currency
       from events where workspace_id = $1 and (status in ('needs', 'missed', 'kept', 'moving') or ${since("$2")}) group by status`,
      [w.id, days],
    ),
    rows<{ source: SourceName; n: number }>(
      `select source, count(*) n from events where workspace_id = $1 and (status in ('needs', 'missed', 'kept', 'moving') or ${since("$2")}) group by source`,
      [w.id, days],
    ),
    row<{ at: Date }>("select received_at at from events where workspace_id = $1 and received_at is not null order by received_at desc limit 1", [w.id]),
    readApps(w.id),
    readOutage(w.id),
    ask.outage ? readOutage(w.id, ask.outage) : null,
    readPast(w.id),
    readAway(w.id),
  ]);

  const n = (s: Status) => byStatus.find((b) => b.status === s)?.n ?? 0;
  const counts = Object.fromEntries(TABS.map((t) => [t, IN_TAB[t].reduce((sum, s) => sum + n(s), 0)])) as Record<Tab, number>;
  const worth = (s: Status): Worth => {
    const b = byStatus.find((x) => x.status === s);
    return { orders: b?.orders ?? 0, amount: b?.amount ?? null, currency: b?.currency ?? null };
  };
  const anyDown = apps.some((a) => a.state === "down");
  // Open the list on whatever matters most right now.
  const best: Tab = counts.missed ? "missed" : counts.needs ? "needs" : anyDown && counts.waiting ? "waiting" : outage && counts.recovered ? "recovered" : "all";
  const tab = ask.tab ?? best;

  return asText<Today>({
    now: new Date().toISOString(),
    days,
    receiverOn: w.receiver_on,
    comparing: w.compare_at !== null && w.receiver_on,
    comparedAt: iso(w.compared_at),
    askAfterMinutes: w.ask_after_minutes,
    counts,
    worth: { needs: worth("needs"), missed: worth("missed") },
    tab,
    rows: await listEvents(w.id, { statuses: IN_TAB[tab], source: ask.source, q: ask.q, days, limit: tab === "missed" || tab === "needs" || ask.q ? 50 : 12 }),
    sent: Object.fromEntries(SOURCES.map((s) => [s, bySource.find((b) => b.source === s)?.n ?? 0])) as Record<SourceName, number>,
    lastReceivedAt: iso(last?.at ?? null),
    firstNeeds: counts.needs ? ((await row<{ id: string }>("select id from events where workspace_id = $1 and status = 'needs' order by sent_at desc, seq desc limit 1", [w.id]))?.id ?? null) : null,
    everReceived: last !== undefined || byStatus.length > 0,
    apps,
    outage,
    picked,
    past,
    away: away!,
    health: await readHealth(w.id, apps, days),
  });
}

const readApps = (workspaceId: string) =>
  rows<AppView>(
    `select a.id, a.name, a.state, a.catching_up "catchingUp", coalesce(o.resumed_at, o.started_at) "downSince", a.last_problem problem, a.checks, a.next_check_at "nextCheckAt",
       (select count(*) from deliveries d where d.app_id = a.id and d.status in ('waiting', 'sending')) waiting,
       (select round(avg(ms)) from (select t.ms from attempts t join deliveries d on d.id = t.delivery_id where d.app_id = a.id and t.result = 'ok' order by t.id desc limit 20) x)::int "typicalMs"
     from apps a left join outages o on o.app_id = a.id and o.ended_at is null
     where a.workspace_id = $1 order by a.created_at`,
    [workspaceId],
  );

/** A week, or longer when an outage nobody has seen yet goes back further. So a long weekend hides nothing. */
async function daysNeeded(workspaceId: string): Promise<Days> {
  const oldest = await row<{ days: number | null }>("select extract(epoch from now() - min(started_at)) / 86400 days from outages where workspace_id = $1 and (seen_at is null or finished_at is null)", [workspaceId]);
  const needed = Number(oldest?.days ?? 0);
  return needed < 6.9 ? 7 : needed < 29.9 ? 30 : 0;
}

const readAway = (workspaceId: string) =>
  row<Today["away"]>(
    `with o as (select id from outages where workspace_id = $1 and finished_at is not null and seen_at is null),
       touched as (select event_id id, outage_id from deliveries where outage_id in (select id from o) union select id, outage_id from events where outage_id in (select id from o))
     select (select count(distinct outage_id) from touched) outages,
       (select count(distinct e.id) from touched t join events e on e.id = t.id where e.status in ('recovered', 'ok')) recovered`,
    [workspaceId],
  );

const readPast = (workspaceId: string) =>
  rows<PastOutage>(
    `select o.id, a.name who, o.started_at "startedAt", o.ended_at "endedAt", ${DOWN_SECONDS} "downSeconds",
       d.total + e.total total, d.back + e.back back, d.needs + e.needs needs, o.finished_at is not null and o.seen_at is null "isNew"
     from outages o left join apps a on a.id = o.app_id
     cross join lateral (select count(*) total, count(*) filter (where status = 'arrived') back, count(*) filter (where status = 'held') needs from deliveries x where x.outage_id = o.id) d
     cross join lateral (select count(*) total, count(*) filter (where status in ('recovered', 'ok')) back, count(*) filter (where status = 'needs') needs from events x where x.outage_id = o.id) e
     where o.workspace_id = $1 order by o.started_at desc limit 20`,
    [workspaceId],
  );

/** Only the time it was really down. Working spells in between don't count. */
const DOWN_SECONDS = "(o.down_before + extract(epoch from coalesce(o.ended_at, now()) - coalesce(o.resumed_at, o.started_at)))::int";

/** One outage in full: the one asked for, or else the one worth talking about. Still going on comes first, then not finished, then the latest nobody has seen. */
async function readOutage(workspaceId: string, id?: string): Promise<OutageView | null> {
  const o = await row<{ id: string; app_id: string | null; who: string | null; started_at: Date; ended_at: Date | null; finished_at: Date | null; reminded_at: Date | null; times: number; seconds: number }>(
    `select o.*, a.name who, ${DOWN_SECONDS} seconds,
       (select count(*) from outages x where x.workspace_id = $1 and x.id <> o.id and x.started_at > now() - interval '24 hours'
          and (exists (select 1 from deliveries d where d.outage_id = x.id) or exists (select 1 from events e where e.outage_id = x.id))) others from outages o left join apps a on a.id = o.app_id
     where o.workspace_id = $1 and case when $2::uuid is null then o.finished_at is null or o.seen_at is null else o.id = $2 end
     order by (o.app_id is null and o.ended_at is not null and o.finished_at is null) desc, (o.ended_at is null) desc, (o.finished_at is null) desc, coalesce(o.finished_at, o.started_at) desc limit 1`,
    [workspaceId, id ?? null],
  );
  if (!o) return null;
  const mine = o.app_id
    ? "select distinct e.id, e.source, d.status = 'arrived' back from deliveries d join events e on e.id = d.event_id where d.outage_id = $1"
    : "select e.id, e.source, e.status in ('recovered', 'ok') back from events e where e.outage_id = $1";
  const [tally, bySource, wait] = await Promise.all([
    tallyOutage(pool, o),
    rows<{ source: SourceName; total: number; back: number }>(`select source, count(*) total, count(*) filter (where back) back from (${mine}) x group by source`, [o.id]),
    row<{ s: number | null }>(
      o.app_id
        ? "select extract(epoch from max(coalesce((select min(t.at) from attempts t where t.delivery_id = d.id and t.result = 'ok'), d.arrived_at) - d.created_at))::int s from deliveries d where d.outage_id = $1 and d.status = 'arrived'"
        : "select extract(epoch from max(coalesce((select min(t.at) from attempts t where t.delivery_id = d.id and t.result = 'ok'), d.arrived_at) - e.sent_at))::int s from events e join deliveries d on d.event_id = e.id where e.outage_id = $1 and d.status = 'arrived'",
      [o.id],
    ),
  ]);
  return {
    id: o.id,
    who: o.who,
    startedAt: o.started_at.toISOString(),
    endedAt: iso(o.ended_at),
    finishedAt: iso(o.finished_at),
    remindedAt: iso(o.reminded_at),
    tally,
    bySource: SOURCES.flatMap((s) => bySource.find((b) => b.source === s) ?? []),
    longestWaitSeconds: wait?.s ?? null,
    times: o.times,
    downSeconds: o.seconds,
  };
}

const SLOTS = 48;
const SLOW_MS = 2_000;

/** 48 bars over the chosen time. A bar with nothing sent stays grey, because we can't say how the app was. */
async function readHealth(workspaceId: string, apps: AppView[], days: Days) {
  const span = (days || 30) * 86_400;
  const slot = span / SLOTS;
  const [traffic, outages] = await Promise.all([
    rows<{ app_id: string; slot: number; ms: number | null }>(
      `select d.app_id, floor(extract(epoch from now() - t.at) / ${slot})::int slot, avg(t.ms) filter (where t.result = 'ok')::float ms
       from attempts t join deliveries d on d.id = t.delivery_id
       where d.workspace_id = $1 and t.at > now() - interval '${span} seconds' group by 1, 2`,
      [workspaceId],
    ),
    rows<{ app_id: string | null; first: number; last: number; seconds: number }>(
      `select app_id, floor(extract(epoch from now() - started_at) / ${slot})::int "first", greatest(0, floor(extract(epoch from now() - coalesce(ended_at, now())) / ${slot}))::int "last",
         least(${span}, ${DOWN_SECONDS}) seconds
       from outages o where workspace_id = $1 and coalesce(ended_at, now()) > now() - interval '${span} seconds'`,
      [workspaceId],
    ),
  ]);
  const received = await rows<{ slot: number }>(
    `select distinct floor(extract(epoch from now() - received_at) / ${slot})::int slot from events where workspace_id = $1 and received_at > now() - interval '${span} seconds'`,
    [workspaceId],
  );
  const slots = (appId: string | null): Slot[] =>
    Array.from({ length: SLOTS }, (_, i) => {
      const ago = SLOTS - 1 - i;
      if (outages.some((o) => o.app_id === appId && ago <= o.first && ago >= o.last)) return "down";
      if (appId === null) return received.some((r) => r.slot === ago) ? "ok" : "none";
      const t = traffic.find((x) => x.app_id === appId && x.slot === ago);
      return !t || t.ms === null ? "none" : t.ms > SLOW_MS ? "slow" : "ok";
    });
  const health = (name: string, appId: string | null): Health => ({ name, slots: slots(appId), downSeconds: outages.filter((o) => o.app_id === appId).reduce((sum, o) => sum + o.seconds, 0) });
  return [health("Holdfast", null), ...apps.map((a) => health(a.name, a.id))];
}

/* ------------------------------------------------------------ one update */

export type Tone = "red" | "amber" | "blue" | "green" | "grey";
export type Moment = { at: string; title: string; text?: string; tone: Tone; icon: "send" | "check" | "x" | "box" | "clock" | "search" | "minus" | "alert" | "person" | "refresh" };
export type Try = { at: string; ms: number; result: string; status: number | null; reply: string | null };
export type Went = { id: string; app: string; appDown: boolean; status: "waiting" | "sending" | "arrived" | "held" | "closed"; kept: boolean; heldFor: HeldFor | null; note: string | null; arrivedAt: string | null; nextAt: string; tries: Try[] };
export type Detail = Row & { externalId: string; type: string; orderNo: string | null; details: [string, string][]; raw: string; repeats: number; missedAt: string | null; went: Went[]; story: Moment[] };

type EventRecord = Omit<Detail, "went" | "story">;

export async function readEvent(workspaceId: string, id: string): Promise<Detail | null> {
  if (!/^[0-9a-f-]{36}$/.test(id)) return null;
  const e = await row<EventRecord>(
    `select ${ROW}, e.external_id "externalId", e.type, e.order_no "orderNo", e.details, e.raw, e.repeats, e.missed_at "missedAt" from events e where e.workspace_id = $1 and e.id = $2`,
    [workspaceId, id],
  );
  if (!e) return null;
  const went = await rows<Went>(
    `select d.id, a.name app, a.state = 'down' "appDown", d.status, d.kept, d.held_for "heldFor", d.note, d.arrived_at "arrivedAt", d.next_at "nextAt",
       coalesce((select jsonb_agg(jsonb_build_object('at', t.at, 'ms', t.ms, 'result', t.result, 'status', t.status_code, 'reply', t.reply) order by t.id) from attempts t where t.delivery_id = d.id), '[]') tries
     from deliveries d join apps a on a.id = d.app_id where d.event_id = $1 order by a.created_at`,
    [id],
  );
  const plain = asText<Omit<Detail, "story">>({ ...e, went });
  return { ...plain, story: tellStory(plain) };
}

const BEGAN: Record<Kind, string> = { order: "Customer paid", refund: "Refund made", stock: "Stock changed in Shopify", address: "Order changed in Shopify", code: "Code pushed", other: "Something happened" };
export const seconds = (ms: number) => (ms < 950 ? `${(Math.max(ms, 10) / 1000).toFixed(ms < 95 ? 2 : 1)} s` : `${(ms / 1000).toFixed(1)} s`);

function tellStory(e: Omit<Detail, "story">): Moment[] {
  const from = SOURCE_LABEL[e.source];
  const story: Moment[] = [{ at: e.sentAt, title: BEGAN[e.kind], tone: "grey", icon: "send" }];
  if (e.missedAt) {
    story.push({ at: e.sentAt, title: `${from} tried to tell us`, text: "Holdfast was down, so it never arrived.", tone: "red", icon: "x" });
    story.push({ at: e.missedAt, title: "We found it was missing", text: `By comparing our list with ${from}’s.`, tone: "amber", icon: "search" });
    if (e.receivedAt) story.push({ at: e.receivedAt, title: `Got it back from ${from}`, tone: "blue", icon: "send" });
  } else if (e.receivedAt)
    story.push({ at: e.receivedAt, title: "Saved by Holdfast", text: e.repeats ? `${from} sent it ${e.repeats} more ${e.repeats === 1 ? "time" : "times"}. We skipped ${e.repeats === 1 ? "that" : "those"}.` : undefined, tone: "green", icon: "check" });

  for (const w of e.went) {
    const sends = w.tries.filter((t) => t.result !== "held" && t.result !== "person");
    const failed = sends.filter((t) => t.result !== "ok" && t.result !== "skipped");
    const last = failed.at(-1);
    if (last)
      story.push({
        at: failed[0]!.at,
        title: failed.some((t) => t.result === "refused") ? `${w.app} said no` : `${w.app} didn’t take it`,
        text: `Tried ${failed.length === 1 ? "once" : `${failed.length} times`}. ${last.status ? `It answered with error ${last.status}.` : `${last.reply}.`}`,
        tone: "amber",
        icon: "clock",
      });
    else if (w.kept) story.push({ at: e.receivedAt ?? e.sentAt, title: "Kept safe", text: `${w.app} was down.`, tone: "amber", icon: "box" });

    for (const t of w.tries) {
      if (t.result === "held") story.push({ at: t.at, title: `Held before ${w.app}`, text: t.reply ?? undefined, tone: "red", icon: "alert" });
      if (t.result === "person") story.push({ at: t.at, title: t.reply ?? "You decided", text: e.went.length > 1 ? w.app : undefined, tone: "grey", icon: "person" });
      if (t.result === "ok") story.push({ at: t.at, title: `Reached ${w.app}`, text: `Accepted in ${seconds(t.ms)}.`, tone: "green", icon: "check" });
    }
    if (w.status === "arrived" && w.arrivedAt && !sends.some((t) => t.result === "ok"))
      story.push({ at: w.arrivedAt, title: `Already in ${w.app}`, text: w.note ?? undefined, tone: "green", icon: "check" });
  }
  story.sort((a, b) => a.at.localeCompare(b.at));

  const now = new Date().toISOString();
  for (const w of e.went) {
    if (w.status === "held") story.push({ at: now, title: "Waiting for you to decide", tone: "grey", icon: "clock" });
    if (w.status === "waiting" || w.status === "sending")
      story.push({ at: now, title: w.appDown ? `Goes out when ${w.app} is back` : `On its way to ${w.app}`, tone: "grey", icon: "clock" });
  }
  if (!e.receivedAt) story.push({ at: now, title: "Waiting for your OK", text: "It goes to your apps once you get it back.", tone: "grey", icon: "clock" });
  return story;
}
