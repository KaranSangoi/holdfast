import type { TestName } from "@/lab/tests";
import type { Mode } from "@/lab/controls";
import { row, rows } from "./db";
import type { Status } from "./view";
import type { Workspace } from "./workspace";

export type LabSlip = "arrived" | "recovered" | "kept" | "moving" | "held" | "closed" | "missed" | "none";
export type LabRow = { id: string; title: string; subtitle: string; amount: number | null; currency: string | null; status: Status; store: LabSlip; email: LabSlip };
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
};

const SLIP = (name: string) => `coalesce((select case when d.status = 'arrived' then case when d.kept or e.missed_at is not null then 'recovered' else 'arrived' end
  when d.status in ('waiting', 'sending') then case when d.kept then 'kept' else 'moving' end else d.status end
  from deliveries d join apps a on a.id = d.app_id where d.event_id = e.id and a.name = '${name}' and a.test_mode is not null), case when e.received_at is null then 'missed' else 'none' end)`;

export async function readLab(w: Workspace): Promise<Lab> {
  const [totals, repeats, apps, runs, shown] = await Promise.all([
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
    // What still needs attention first, then the newest.
    rows<LabRow>(
      `select e.id, e.title, e.subtitle, e.amount, e.currency, e.status, ${SLIP("Test store")} store, ${SLIP("Test email")} email
       from events e where e.workspace_id = $1 and exists (select 1 from sender_events s where s.workspace_id = $1 and s.external_id = e.external_id)
       order by case e.status when 'needs' then 0 when 'missed' then 1 when 'kept' then 2 when 'moving' then 3 else 4 end, e.seq desc limit 10`,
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
  };
}
