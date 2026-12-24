import { SOURCE_LABEL } from "@/lib/sources";
import type { Row, Status } from "@/lib/view";
import { Chip } from "./ui";
import { amount, clock, dayOf, STATUS, WHY } from "./words";

export function StatusChip({ status, solid }: { status: Status; solid?: boolean }) {
  const [label, tone, icon] = STATUS[status];
  return (
    <Chip tone={tone} icon={icon} solid={solid}>
      {label}
    </Chip>
  );
}

const COLUMNS = "md:grid-cols-[116px_minmax(0,1.5fr)_minmax(0,1fr)_104px_96px]";

type Props = {
  rows: Row[];
  now: string;
  openId?: string | null;
  onOpen: (id: string) => void;
  /** Tick boxes show up only where there's something to do with several at once. */
  picked?: Set<string>;
  onPick?: (ids: string[], on: boolean) => void;
  timeLabel?: string;
};

export function EventList({ rows, now, openId, onOpen, picked, onPick, timeLabel = "Sent" }: Props) {
  const allOn = !!picked && rows.length > 0 && rows.every((r) => picked.has(r.id));
  const needs = rows.length > 0 && rows.every((r) => r.status === "needs");
  return (
    <>
      <div className="flex min-h-10 items-center border-b border-line bg-head text-sm font-semibold text-soft max-md:has-[>:only-child]:hidden">
        {picked && onPick && (
          <label className="flex min-h-11 flex-none items-center gap-3 pl-4 md:w-[38px]">
            <input type="checkbox" className="size-5 accent-navy" checked={allOn} onChange={(e) => onPick(rows.map((r) => r.id), e.target.checked)} aria-label="Select everything in this list" />
            <span className="md:hidden">Select all</span>
          </label>
        )}
        <div className={`hidden flex-1 gap-x-3.5 px-4 md:grid ${COLUMNS}`}>
          <span>Status</span>
          <span>Update</span>
          <span>{needs ? "Why it needs you" : "From"}</span>
          <span className="text-right">Amount</span>
          <span className="text-right">{timeLabel}</span>
        </div>
      </div>
      <ul>
        {rows.map((r) => (
          <li key={r.id} className={`flex border-b border-line last:border-b-0 ${openId === r.id ? "bg-pick" : "hover:bg-head"}`}>
            {picked && onPick && (
              <label className="flex flex-none items-center pl-4 md:w-[38px]">
                <input type="checkbox" className="size-5 accent-navy" checked={picked.has(r.id)} onChange={(e) => onPick([r.id], e.target.checked)} aria-label={`Select ${r.title}, ${r.subtitle}`} />
              </label>
            )}
            <button
              type="button"
              id={`row-${r.id}`}
              onClick={() => onOpen(r.id)}
              aria-expanded={openId === r.id}
              className={`grid min-h-[62px] min-w-0 flex-1 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3.5 gap-y-1 px-4 py-2 text-left -outline-offset-2 ${COLUMNS}`}
            >
              <span className="max-md:order-3 max-md:flex max-md:flex-wrap max-md:items-center max-md:gap-2">
                <StatusChip status={r.status} />
                {r.heldFor && <span className="text-sm font-semibold text-red-text md:hidden">{WHY[r.heldFor]}</span>}
              </span>
              <span className="min-w-0">
                <span className="block truncate font-bold">{r.title}</span>
                <span className="block truncate text-sm text-soft">{r.subtitle}</span>
              </span>
              <span className={`text-sm max-md:hidden ${r.heldFor ? "font-semibold text-red-text" : "text-soft"}`}>{r.heldFor && needs ? WHY[r.heldFor] : SOURCE_LABEL[r.source]}</span>
              <span className="text-right font-semibold">{amount(r.amount, r.currency)}</span>
              <span className="text-right text-sm text-soft max-md:order-4">
                {clock(r.sentAt)}
                {dayOf(r.sentAt, now) && <span className="block">{dayOf(r.sentAt, now)}</span>}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </>
  );
}
