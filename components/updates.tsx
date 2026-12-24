"use client";

import { useDeferredValue, useState } from "react";
import { sendAgain } from "@/app/actions";
import type { SourceName } from "@/lib/sources";
import type { News } from "@/lib/news";
import type { Detail, Row, Status } from "@/lib/view";
import { EventDetail } from "./event-detail";
import { EventList } from "./event-list";
import { useAct, useLive, useNews, useReady } from "./live";
import { PageHead } from "./shell";
import { SidePanel, useOpenEvent } from "./side-panel";
import { Skeleton } from "./skeleton";
import { DetailWaiting, Filters } from "./today";
import { Button, Card, Empty, FIELD } from "./ui";
import { STATUS, updates } from "./words";

const STEP = 50;

export function AllUpdates() {
  const [typed, setTyped] = useState("");
  const [source, setSource] = useState<SourceName | "">("");
  const [status, setStatus] = useState<Status | "">("");
  const [limit, setLimit] = useState(STEP);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [sure, setSure] = useState(false);
  const { id, open, close } = useOpenEvent();
  const q = useDeferredValue(typed);
  const ready = useReady();

  const query = new URLSearchParams({ all: "1", limit: String(limit) });
  if (q.trim()) query.set("q", q.trim());
  if (source) query.set("source", source);
  if (status) query.set("status", status);
  if (id) query.set("event", id);
  const { data, lostAt, refresh } = useLive<{ rows: Row[]; more: boolean; event: Detail | null; news: News | null }>(`/api/today?${query}`, 4_000);
  const { busy, act } = useAct(refresh);
  useNews(data?.news);
  if (!ready || (!data && !lostAt)) return <Skeleton title="All updates" />;

  const rows = data?.rows ?? [];
  const now = new Date().toISOString();
  const event = id && data?.event?.id === id ? data.event : null;
  const filtered = !!q.trim() || !!source || !!status;
  const chosen = rows.filter((r) => picked.has(r.id));
  const already = chosen.filter((r) => r.status === "ok" || r.status === "recovered").length;
  const clear = () => {
    setPicked(new Set());
    setSure(false);
  };

  return (
    <>
      <PageHead title="All updates" note="Everything that ever came in, newest first" lostAt={lostAt} />
      <div className={`grid items-start gap-3 sm:gap-[18px] ${id ? "lg:grid-cols-[minmax(0,1fr)_minmax(340px,384px)]" : ""}`}>
        <Card className="min-w-0">
          <Filters typed={typed} onType={(v) => (setTyped(v), setLimit(STEP))} source={source} onSource={(v) => (setSource(v), setLimit(STEP))}>
            <select aria-label="Status" value={status} onChange={(e) => (setStatus(e.target.value as Status | ""), setLimit(STEP), clear())} className={`${FIELD} flex-1 px-2.5 sm:w-auto sm:flex-none`}>
              <option value="">Any status</option>
              {(Object.keys(STATUS) as Status[]).map((s) => (
                <option key={s} value={s}>
                  {STATUS[s][0]}
                </option>
              ))}
            </select>
          </Filters>
          {chosen.length > 0 && (
            <div className="sticky top-0 z-[5] flex flex-wrap items-center gap-2 border-b border-line bg-pick px-4 py-2" aria-live="polite">
              <span className="mr-auto font-semibold">
                {sure ? `Send ${updates(chosen.length)} again?${already ? ` Your apps already have ${already === chosen.length ? (already === 1 ? "it" : "them") : already}.` : ""}` : `${chosen.length} selected`}
              </span>
              <Button kind="quiet" onClick={sure ? () => setSure(false) : clear}>
                {sure ? "Cancel" : "Clear"}
              </Button>
              {sure ? (
                <Button kind="main" icon="send" disabled={!!busy} onClick={async () => (await act("again", () => sendAgain(chosen.map((r) => r.id)))) && clear()}>
                  Yes, send
                </Button>
              ) : (
                <Button kind="main" icon="send" onClick={() => setSure(true)}>
                  Send again
                </Button>
              )}
            </div>
          )}
          {rows.length ? (
            <EventList
              rows={rows}
              now={now}
              openId={id}
              onOpen={open}
              picked={picked}
              onPick={(ids, on) => {
                setSure(false);
                setPicked((old) => (on ? new Set([...old, ...ids]) : new Set([...old].filter((x) => !ids.includes(x)))));
              }}
            />
          ) : filtered ? (
            <Empty icon="search" tone="grey" title="No updates match">
              <Button onClick={() => (setTyped(""), setSource(""), setStatus(""))}>Clear the filters</Button>
            </Empty>
          ) : (
            <Empty icon="box" tone="grey" title="Nothing has come in yet" text="Every update is kept here with what happened to it, so you can look it up or send it again." />
          )}
          {data?.more && (
            <div className="border-t border-line p-3">
              <Button className="w-full" disabled={limit >= 1_000} onClick={() => setLimit(limit + STEP * (limit >= 200 ? 4 : 1))}>
                {limit >= 1_000 ? "Showing the newest 1,000. Search to find older ones." : `Show more, ${rows.length} so far`}
              </Button>
            </div>
          )}
        </Card>
        <SidePanel open={!!id} label="Update details">
          {event ? <EventDetail event={event} now={now} onClose={close} onChange={refresh} /> : <DetailWaiting onClose={close} />}
        </SidePanel>
      </div>
    </>
  );
}
