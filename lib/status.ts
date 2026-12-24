import type { Db } from "./db";

/** One slip per app. If the app is down right now, the slip starts out as "kept safe". */
export async function makeDeliveries(db: Db, eventIds: string[]) {
  await db.query(
    `insert into deliveries (workspace_id, event_id, app_id, priority, kept, outage_id)
     select e.workspace_id, e.id, a.id, case e.kind when 'order' then 1 when 'refund' then 2 else 5 end, a.state = 'down', o.id
     from events e
     join apps a on a.workspace_id = e.workspace_id
     left join outages o on o.app_id = a.id and o.ended_at is null
     where e.id = any($1)
     on conflict (event_id, app_id) do nothing`,
    [eventIds],
  );
}

/**
 * Works out the one word shown for an event from all of its slips. The worst news wins.
 * Must run inside a transaction, after the slips have changed.
 * Every event has exactly one status, so the counts on screen always add up to the total.
 */
export async function refreshStatus(db: Db, eventIds: string[]) {
  // Lock first, count second. Two apps can answer for the same event at the same moment,
  // and without this each would count before seeing the other's answer.
  await db.query("select 1 from events where id = any($1) order by id for update", [eventIds]);
  await db.query(
    `update events e set status = case
       when e.received_at is null then 'missed'
       when d.held then 'needs'
       when d.waiting and d.kept then 'kept'
       when d.waiting then 'moving'
       when d.closed then 'closed'
       when d.was_kept or e.missed_at is not null then 'recovered'
       else 'ok' end
     from (
       select x.id,
         coalesce(bool_or(d.status = 'held'), false) as held,
         coalesce(bool_or(d.status in ('waiting', 'sending')), false) as waiting,
         coalesce(bool_or(d.status in ('waiting', 'sending') and d.kept), false) as kept,
         coalesce(bool_or(d.status = 'closed'), false) as closed,
         coalesce(bool_or(d.kept), false) as was_kept
       from unnest($1::uuid[]) as x(id) left join deliveries d on d.event_id = x.id
       group by x.id
     ) d
     where e.id = d.id`,
    [eventIds],
  );
}
