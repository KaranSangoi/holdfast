import type { TestName } from "@/lab/tests";
import type { Mode } from "@/lab/controls";
import { row, rows } from "./db";
import type { Status } from "./view";
import { type News, readNews } from "./news";
import type { Workspace } from "./workspace";

export type LabShow = "all" | "last" | "needs" | "missed" | "waiting" | "recovered";
export const LAB_SHOWS: LabShow[] = ["all", "last", "needs", "missed", "waiting", "recovered"];
const STATUSES: Record<LabShow, Status[] | null> = { all: null, last: null, needs: ["needs"], missed: ["missed"], waiting: ["kept", "moving"], recovered: ["recovered"] };

export type LabSlip = "arrived" | "recovered" | "kept" | "moving" | "held" | "closed" | "missed" | "none";
export type LabRow = { id: string; title: string; subtitle: string; amount: number | null; currency: string | null; status: Status; store: LabSlip; email: LabSlip; sentAt: string; mine: boolean };
export type LabApp = { name: "Test store" | "Test email"; mode: Mode; state: "ok" | "down"; arrived: number; kept: number; moving: number; held: number };
export type LabRun = { test: TestName; running: boolean; passed: boolean | null; result: string | null; seconds: number };
export type Lab = {
  receiverOn: boolean;
  comparing: boolean;
  queued: number; // still to be sent
  sent: number; // different updates sent since "Clear all"
  saved: number;
  missed: number;
  unsaved: number; // turned away while Holdfast is off
  repeats: number;
  apps: LabApp[];
  runs: LabRun[];
  runningAll: boolean;
  canRepeat: boolean;
  rows: LabRow[];
  counts: Record<LabShow, number>;
  last: LastSend | null; // what you sent by hand, unless a test ran after it
  news: News | null;
};
export type SendCounts = { arrived: number; late: number; kept: number; moving: number; held: number };
export type LastSend = {
  kind: string;
  again: boolean;
  at: string;
  total: number;
  saved: number;
  unsaved: number; // sent, but Holdfast was off
  missed: number; // found by comparing, not sent on yet
  found: number; // missed at first, then got back
  twice: number; // orders an app has more than once. Should always be 0.
  waitedSeconds: number;
  store: SendCounts;
  email: SendCounts;
};

const SLIP = (name: string) => `coalesce((select case when d.status = 'arrived' then case when d.kept or e.missed_at is not null then 'recovered' else 'arrived' end
  when d.status in ('waiting', 'sending') then case when d.kept then 'kept' else 'moving' end else d.status end
  from deliveries d join apps a on a.id = d.app_id where d.event_id = e.id and a.name = '${name}' and a.test_mode is not null), case when e.received_at is null then 'missed' else 'none' end)`;

async function readLastSend(workspaceId: string): Promise<(LastSend & { id: number }) | null> {
  const send = await row<{ id: number; kind: string; again: boolean; at: Date }>(
    `select id, kind, again, at from lab_sends s where workspace_id = $1
       and not exists (select 1 from lab_runs r where r.workspace_id = $1 and coalesce(r.finished_at, now()) > s.at) order by id desc limit 1`,
    [workspaceId],
  );
  if (!send) return null;
  const counts = (name: string) => `(select jsonb_build_object(
      'arrived', count(*) filter (where d.status = 'arrived'),
      'late', count(*) filter (where d.status = 'arrived' and d.kept),
      'kept', count(*) filter (where d.status in ('waiting', 'sending') and d.kept),
      'moving', count(*) filter (where d.status in ('waiting', 'sending') and not d.kept),
      'held', count(*) filter (where d.status = 'held'))
    from ours o join deliveries d on d.event_id = o.id join apps a on a.id = d.app_id where a.name = '${name}' and a.test_mode is not null)`;
  const facts = await row<Omit<LastSend, "kind" | "again" | "at">>(
    `with mine as (select source, external_id, bool_or(accepted) accepted from sender_events where send_id = $2 group by 1, 2),
       ours as (select e.id, e.external_id, e.received_at, e.missed_at, e.sent_at from events e join mine m using (source, external_id) where e.workspace_id = $1)
     select (select count(*) from mine) total,
       (select count(*) from ours where received_at is not null) saved,
       (select count(*) from mine m where accepted = false and not exists (select 1 from ours o where o.external_id = m.external_id)) unsaved,
       (select count(*) from ours where received_at is null) missed,
       (select count(*) from ours where received_at is not null and missed_at is not null) found,
       (select count(*) from test_orders t join apps a on a.id = t.app_id join ours o using (external_id) where a.workspace_id = $1 and t.times > 1) twice,
       (select coalesce(extract(epoch from max(d.arrived_at - d.created_at)), 0)::float from ours o join deliveries d on d.event_id = o.id where d.kept) "waitedSeconds",
       ${counts("Test store")} store, ${counts("Test email")} email`,
    [workspaceId, send.id],
  );
  return { ...facts!, id: send.id, kind: send.kind, again: send.again, at: send.at.toISOString() };
}

export async function readLab(w: Workspace, ask: { show: LabShow; limit: number } = { show: "all", limit: 20 }): Promise<Lab> {
  const last = await readLastSend(w.id);
  const [news, totals, repeats, apps, runs, shown, byStatus] = await Promise.all([
    readNews(w.id),
    row<{ queued: number; sent: number; saved: number; missed: number; unsaved: number }>(
      `with mine as (select source, external_id, bool_or(sent_at is not null) sent, bool_or(accepted is not null) done from sender_events where workspace_id = $1 group by 1, 2)
       select count(*) filter (where not sent) queued, count(*) filter (where sent) sent, count(*) filter (where e.received_at is not null) saved,
         count(*) filter (where e.id is not null and e.received_at is null) missed, count(*) filter (where e.id is null and done) unsaved
       from mine m left join events e on e.workspace_id = $1 and e.source = m.source and e.external_id = m.external_id`,
      [w.id],
    ),
    row<{ n: number }>("select coalesce(sum(repeats), 0)::int n from events e where workspace_id = $1 and repeats > 0 and exists (select 1 from sender_events s where s.workspace_id = $1 and s.external_id = e.external_id)", [w.id]),
    rows<LabApp>(
      `select a.name, a.test_mode mode, a.state, count(*) filter (where d.status = 'arrived') arrived, count(*) filter (where d.status in ('waiting', 'sending') and d.kept) kept,
         count(*) filter (where d.status in ('waiting', 'sending') and not d.kept) moving, count(*) filter (where d.status = 'held') held
       from apps a left join deliveries d on d.app_id = a.id where a.workspace_id = $1 and a.test_mode is not null group by a.id order by a.created_at`,
      [w.id],
    ),
    rows<LabRun & { run_next: boolean }>(
      `select distinct on (test) test, finished_at is null running, passed, result, extract(epoch from coalesce(finished_at, now()) - started_at)::float seconds, run_next
       from lab_runs where workspace_id = $1 order by test, id desc`,
      [w.id],
    ),
    // Straight from the database, newest first. The ones you just sent are marked.
    rows<LabRow>(
      `select e.id, e.title, e.subtitle, e.amount, e.currency, e.status, e.sent_at "sentAt", coalesce(s.mine, false) mine, ${SLIP("Test store")} store, ${SLIP("Test email")} email
       from events e join (select source, external_id, bool_or(send_id = $2) mine from sender_events where workspace_id = $1 group by 1, 2) s using (source, external_id)
       where e.workspace_id = $1 and ($3::text[] is null or e.status = any($3)) and (not $4 or s.mine)
       order by e.seq desc limit $5`,
      [w.id, last?.id ?? null, STATUSES[ask.show], ask.show === "last", ask.limit],
    ),
    rows<{ status: Status; n: number }>(
      "select status, count(*) n from events e where workspace_id = $1 and exists (select 1 from sender_events s where s.workspace_id = $1 and s.source = e.source and s.external_id = e.external_id) group by 1",
      [w.id],
    ),
  ]);
  return {
    receiverOn: w.receiver_on,
    comparing: w.compare_at !== null && w.receiver_on,
    ...totals!,
    repeats: repeats!.n,
    apps,
    runs: runs.map(({ run_next: _, ...r }) => r),
    runningAll: runs.some((r) => r.running && r.run_next),
    canRepeat: totals!.saved > 0,
    rows: shown,
    counts: Object.fromEntries(
      LAB_SHOWS.map((show) => [show, show === "last" ? (last ? last.saved + last.missed : 0) : byStatus.filter((b) => STATUSES[show]?.includes(b.status) ?? true).reduce((sum, b) => sum + b.n, 0)]),
    ) as Record<LabShow, number>,
    last,
    news,
  };
}
