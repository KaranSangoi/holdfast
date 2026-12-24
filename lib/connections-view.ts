import { rows } from "./db";
import type { SourceName } from "./sources";
import type { Workspace } from "./workspace";

export type SourceCard = { name: SourceName; url: string; secret: string; rejected: number; rejectedAt: Date | null; lastAt: Date | null };
export type AppCard = { id: string; name: string; url: string; secret: string; lookupUrl: string | null; makesOrders: boolean; skipsRepeats: boolean; isTest: boolean; state: "ok" | "down"; waiting: number };
export type MessageRow = { id: number; at: Date; tone: "red" | "amber" | "green"; body: string; sent: boolean };
export type Connections = { sources: SourceCard[]; apps: AppCard[]; messages: MessageRow[]; askAfterMinutes: number; messageUrl: string | null; phoneLink: string };

export async function readConnections(w: Workspace): Promise<Connections> {
  const base = process.env.APP_URL ?? "";
  const [sources, apps, messages] = await Promise.all([
    rows<Omit<SourceCard, "url">>(
      `select s.name, s.secret, s.rejected, s.rejected_at "rejectedAt", (select max(received_at) from events e where e.workspace_id = s.workspace_id and e.source = s.name) "lastAt"
       from sources s where s.workspace_id = $1 order by array_position(array['stripe', 'shopify', 'github'], s.name)`,
      [w.id],
    ),
    rows<AppCard>(
      `select a.id, a.name, a.url, a.secret, a.lookup_url "lookupUrl", a.makes_orders "makesOrders", a.skips_repeats "skipsRepeats", a.test_mode is not null "isTest", a.state,
         (select count(*) from deliveries d where d.app_id = a.id and d.status <> 'arrived' and d.status <> 'closed') waiting
       from apps a where a.workspace_id = $1 order by a.created_at`,
      [w.id],
    ),
    rows<MessageRow>("select id, at, tone, body, sent from messages where workspace_id = $1 order by id desc limit 6", [w.id]),
  ]);
  return {
    sources: sources.map((s) => ({ ...s, url: `${base}/in/${w.id}/${s.name}` })),
    apps,
    messages,
    askAfterMinutes: w.ask_after_minutes,
    messageUrl: w.message_url,
    phoneLink: `${base}/?w=${w.id}`,
  };
}
