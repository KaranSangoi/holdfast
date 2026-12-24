import { row } from "./db";

/** The newest message. Any open page shows it as a notification the moment it's written. */
export type News = { id: number; tone: "red" | "amber" | "green"; body: string };

export const readNews = async (workspaceId: string) => (await row<News>("select id, tone, body from messages where workspace_id = $1 order by id desc limit 1", [workspaceId])) ?? null;
