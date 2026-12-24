import type { ButtonHTMLAttributes, ReactNode } from "react";
import type { Tone } from "@/lib/view";

const PATHS = {
  check: "M4 10.5l4 4 8-9",
  x: "M5 5l10 10M15 5L5 15",
  clock: "M10 3a7 7 0 1 0 .01 0M10 6.2V10l2.6 1.8",
  alert: "M10 3L18 17H2zM10 8.2v4M10 14.4v.1",
  send: "M4 10h12M11 5l5 5-5 5",
  down: "M10 4v12M5 11l5 5 5-5",
  next: "M8 5l5 5-5 5",
  back: "M12 5l-5 5 5 5",
  fold: "M5.5 8l4.5 4.5L14.5 8",
  minus: "M5 10h10",
  plus: "M10 4.5v11M4.5 10h11",
  home: "M3 9l7-6 7 6v8h-5v-5H8v5H3z",
  list: "M7 5h10M7 10h10M7 15h10M3 5h.1M3 10h.1M3 15h.1",
  plug: "M7 3v4M13 3v4M5 7h10v3a5 5 0 0 1-10 0zM10 15v3",
  flask: "M8 3h4M8.5 3v5L4 16.5h12L11.5 8V3M6.3 12.5h7.4",
  search: "M9 3.5a5.5 5.5 0 1 0 .01 0M13 13l4 4",
  refresh: "M16 6.5A7 7 0 1 0 17 11M16.5 3v4h-4",
  box: "M3.5 7.5h13v9h-13zM3 4h14v3.5H3zM8 11h4",
  person: "M10 3.5a3 3 0 1 0 .01 0M4.5 17c0-3.3 2.4-5 5.5-5s5.5 1.7 5.5 5",
  copy: "M7 7h9v9H7zM4 13V4h9",
} as const;
export type IconName = keyof typeof PATHS;

export function Icon({ name, size = 18, weight = 1.8, className = "" }: { name: IconName; size?: number; weight?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" aria-hidden="true" className={`flex-none ${className}`}>
      <path d={PATHS[name]} fill="none" stroke="currentColor" strokeWidth={weight} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export const TINT: Record<Tone, string> = {
  red: "border-red-line bg-red-tint text-red-text",
  amber: "border-amber-line bg-amber-tint text-amber-text",
  blue: "border-blue-line bg-blue-tint text-blue-text",
  green: "border-green-line bg-green-tint text-green-text",
  grey: "border-grey-line bg-grey-tint text-grey-text",
};

/** Always a colour, a shape and a word together, so nobody has to rely on colour alone. */
export function Chip({ tone, icon, solid, children }: { tone: Tone; icon: IconName; solid?: boolean; children: ReactNode }) {
  return (
    <span className={`inline-flex h-[26px] items-center gap-[5px] whitespace-nowrap rounded-[5px] border pr-[9px] pl-[7px] text-xs font-semibold ${solid && tone === "red" ? "border-red bg-red text-white" : TINT[tone]}`}>
      <Icon name={icon} size={15} weight={2.2} />
      {children}
    </span>
  );
}

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & { kind?: "main" | "plain" | "quiet"; icon?: IconName };

export function Button({ kind = "plain", icon, className = "", children, ...rest }: ButtonProps) {
  const look = {
    main: "bg-navy px-4 font-bold text-white hover:bg-[#28405f]",
    plain: "border border-edge bg-white px-4 font-semibold text-ink hover:bg-head",
    quiet: "px-2 font-semibold underline decoration-edge underline-offset-4 hover:decoration-ink",
  }[kind];
  return (
    <button type="button" {...rest} className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-md text-center disabled:cursor-default disabled:opacity-45 ${look} ${className}`}>
      {icon && <Icon name={icon} />}
      {children}
    </button>
  );
}

export function Card({ title, aside, children, className = "" }: { title?: ReactNode; aside?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`overflow-hidden rounded-lg border border-line bg-white ${className}`}>
      {title && (
        <div className="flex min-h-[54px] flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-line px-[18px] py-2.5">
          <h2 className="text-lg">{title}</h2>
          {aside && <div className="text-sm text-soft">{aside}</div>}
        </div>
      )}
      {children}
    </section>
  );
}

export function Steps({ items }: { items: ReactNode[] }) {
  return (
    <ol className="grid gap-2.5">
      {items.map((item, i) => (
        <li key={i} className="flex gap-2.5">
          <span aria-hidden="true" className="size-6 flex-none rounded-full bg-[#e3e9f1] text-center text-xs leading-6 font-bold">
            {i + 1}
          </span>
          <span className="min-w-0">{item}</span>
        </li>
      ))}
    </ol>
  );
}

export function Facts({ items, wide }: { items: [string, ReactNode][]; wide?: boolean }) {
  return (
    <dl className={`grid gap-x-3 gap-y-[7px] ${wide ? "grid-cols-[112px_minmax(0,1fr)]" : "grid-cols-[92px_minmax(0,1fr)]"}`}>
      {items.map(([label, value]) => (
        <div key={label} className="contents">
          <dt className="text-soft">{label}</dt>
          <dd className="[overflow-wrap:anywhere]">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

export function Empty({ icon = "check", tone = "green", title, text, children }: { icon?: IconName; tone?: Tone; title: string; text?: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-1 px-5 py-12 text-center">
      <span className={`mb-2 flex size-11 items-center justify-center rounded-full ${TINT[tone]}`}>
        <Icon name={icon} size={24} weight={2.2} />
      </span>
      <span className="text-lg font-bold">{title}</span>
      {text && <span className="max-w-[46ch] text-balance text-soft">{text}</span>}
      {children && <div className="mt-3">{children}</div>}
    </div>
  );
}

export const FIELD = "h-11 w-full rounded-md border border-edge bg-white px-3";

export function Seg<T extends string | number>({ label, value, options, onPick, disabled }: { label: string; value: T; options: [T, string][]; onPick: (v: T) => void; disabled?: boolean }) {
  return (
    <div role="group" aria-label={label} className="flex rounded-md bg-ground p-[3px]">
      {options.map(([v, text]) => (
        <button
          key={v}
          type="button"
          disabled={disabled}
          aria-pressed={v === value}
          onClick={() => onPick(v)}
          className={`min-h-11 flex-1 rounded-[6px] px-1 text-center disabled:cursor-default disabled:opacity-55 ${v === value ? "bg-white font-bold ring-1 ring-edge" : "font-medium text-soft hover:text-ink"}`}
        >
          {text}
        </button>
      ))}
    </div>
  );
}
