"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { Result } from "@/app/actions";
import type { News } from "@/lib/news";

/** True once the page runs in the browser. Times are shown in the reader's own time zone, which the server can't know. */
export const useReady = () => useSyncExternalStore(() => () => {}, () => true, () => false);

/**
 * Keeps a screen up to date by asking again every few seconds.
 * It rests while the tab is hidden, and if we can't be reached it keeps the last answer and says so.
 */
export function useLive<T>(url: string, everyMs: number, first?: T) {
  const [data, setData] = useState<T | undefined>(first);
  const [lostAt, setLostAt] = useState<string | null>(null);
  const latest = useRef(0);

  const refresh = useCallback(async () => {
    const mine = ++latest.current;
    try {
      const reply = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(10_000) });
      if (!reply.ok) throw new Error(String(reply.status));
      const next = (await reply.json()) as T;
      // A slow old answer must not overwrite a newer one.
      if (mine !== latest.current) return;
      setData(next);
      setLostAt(null);
    } catch {
      if (mine === latest.current) setLostAt((at) => at ?? new Date().toISOString());
    }
  }, [url]);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    let stopped = false;
    const loop = async () => {
      if (!document.hidden) await refresh();
      if (!stopped) timer = setTimeout(loop, everyMs);
    };
    void loop();
    const wake = () => !document.hidden && void refresh();
    document.addEventListener("visibilitychange", wake);
    return () => {
      stopped = true;
      latest.current++;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", wake);
    };
  }, [refresh, everyMs]);

  return { data, lostAt, refresh };
}

export type Say = (text: string, tone?: News["tone"]) => void;
export const ToastContext = createContext<Say>(() => {});
export const useSay = () => useContext(ToastContext);

/** Pops up a new message once. Messages from before the page was opened stay quiet. */
export function useNews(news: News | null | undefined) {
  const say = useSay();
  const seen = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (news === undefined) return;
    const id = news?.id ?? 0;
    if (news && seen.current !== undefined && id > seen.current) say(news.body, news.tone);
    seen.current = id;
  }, [news, say]);
}

/** Runs a button's action, says how it went, and stops a second press while the first is still going. */
export function useAct(after?: () => unknown) {
  const say = useSay();
  const [busy, setBusy] = useState<string | null>(null);
  const act = async (name: string, job: () => Promise<Result>) => {
    if (busy) return false;
    setBusy(name);
    try {
      const result = await job();
      if (result.text) say(result.text, result.ok ? (result.tone ?? "green") : "red");
      await after?.();
      return result.ok;
    } catch {
      say("That didn’t go through. Check your internet and try again.", "red");
      return false;
    } finally {
      setBusy(null);
    }
  };
  return { busy, act };
}

export async function copy(text: string, say: Say, done: string) {
  try {
    await navigator.clipboard.writeText(text);
    say(done);
  } catch {
    say("Your browser didn’t let us copy. Select the text and copy it yourself.", "red");
  }
}
