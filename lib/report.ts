import { row, rows } from "./db";
import type { HeldFor } from "./view";

/** One update an outage held up, and where it stands now. */
export type Affected = {
  kind: "order" | "refund" | "stock" | "address" | "code" | "other";
  externalId: string;
  title: string;
  subtitle: string;
  orderNo: string | null;
  email: string | null;
  amount: number | null;
  currency: string | null;
  sentAt: string;
  arrivedAt: string | null;
  state: "in" | "held" | "out";
  heldFor: HeldFor | null;
};
export type ReportFacts = {
  makesOrders: boolean; // false when only something like email was down, so the orders themselves were on time
  problem: string | null; // the first thing the app answered when it broke
  updates: Affected[]; // oldest first
};

/** The updates behind one outage. Asked for when a report is on screen, because it can be hundreds of rows. */
export async function readReport(workspaceId: string, outageId: string): Promise<ReportFacts | null> {
  const o = await row<{ app_id: string | null; makes_orders: boolean | null }>("select o.app_id, a.makes_orders from outages o left join apps a on a.id = o.app_id where o.id = $1 and o.workspace_id = $2", [outageId, workspaceId]);
  if (!o) return null;
  const COLUMNS = `e.kind, e.external_id "externalId", e.title, e.subtitle, e.order_no "orderNo", e.email, e.amount, e.currency, e.sent_at "sentAt"`;
  const [updates, broke] = await Promise.all([
    rows<Affected>(
      o.app_id
        ? `select ${COLUMNS}, d.arrived_at "arrivedAt", case d.status when 'arrived' then 'in' when 'closed' then 'out' else 'held' end state, d.held_for "heldFor"
           from deliveries d join events e on e.id = d.event_id where d.outage_id = $1 order by e.sent_at, e.seq`
        : `select ${COLUMNS}, (select max(d.arrived_at) from deliveries d where d.event_id = e.id) "arrivedAt",
             case when e.status in ('recovered', 'ok') then 'in' when e.status = 'closed' then 'out' else 'held' end state,
             (select d.held_for from deliveries d where d.event_id = e.id and d.status = 'held' limit 1) "heldFor"
           from events e where e.outage_id = $1 order by e.sent_at, e.seq`,
      [outageId],
    ),
    row<{ status_code: number | null }>(
      "select t.status_code from attempts t join deliveries d on d.id = t.delivery_id where d.outage_id = $1 and t.result in ('down', 'unclear') order by t.id limit 1",
      [outageId],
    ),
  ]);
  return {
    makesOrders: o.app_id === null || !!o.makes_orders,
    problem: !o.app_id || !broke ? null : broke.status_code ? `It answered with error ${broke.status_code}` : "It didn’t answer",
    updates,
  };
}
