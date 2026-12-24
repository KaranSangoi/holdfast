import { type Db, pool, row, rows } from "@/lib/db";
import { send } from "@/lib/safe-http";

export type Tone = "red" | "amber" | "green";

/** Writes a message down. It shows on screen straight away, and goes to Slack or Discord if one is set up. */
export async function tell(db: Db, workspaceId: string, tone: Tone, body: string) {
  await db.query("insert into messages (workspace_id, tone, body) values ($1, $2, $3)", [workspaceId, tone, body]);
}

export async function postMessage(address: string, text: string) {
  // Slack reads "text" and Discord reads "content". Each ignores the other.
  const body = JSON.stringify(new URL(address).hostname.endsWith("slack.com") ? { text } : { content: text });
  const reply = await send(address, { method: "POST", headers: { "content-type": "application/json" }, body, timeoutMs: 5_000 });
  return reply.kind === "answered" && reply.status < 300;
}

/** Tries again for ten minutes, so one bad moment at Slack doesn't lose the message. */
export async function sendMessages() {
  const due = await rows<{ id: number; body: string; message_url: string }>(
    `select m.id, m.body, w.message_url from messages m join workspaces w on w.id = m.workspace_id
     where not m.sent and w.message_url is not null and m.at > now() - interval '10 minutes' order by m.id limit 10`,
  );
  await Promise.all(
    due.map(async (m) => {
      if (await postMessage(m.message_url, `Holdfast: ${m.body}`)) await pool.query("update messages set sent = true where id = $1", [m.id]);
    }),
  );
}

export async function appName(db: Db, appId: string) {
  return (await row<{ name: string }>("select name from apps where id = $1", [appId], db))?.name ?? "The app";
}

export const count = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en-IN")} ${n === 1 ? one : many}`;
