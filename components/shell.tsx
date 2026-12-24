"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { type ReactNode, useCallback, useRef, useState } from "react";
import type { News } from "@/lib/news";
import { ToastContext } from "./live";
import { Icon, type IconName } from "./ui";

const PAGES: [href: string, label: string, short: string, icon: IconName][] = [
  ["/", "Overview", "Overview", "home"],
  ["/updates", "All updates", "Updates", "list"],
  ["/connections", "Connections", "Connect", "plug"],
  ["/try", "Try it out", "Try it", "flask"],
];

export function Shell({ children }: { children: ReactNode }) {
  const path = usePathname();
  const [toast, setToast] = useState<{ text: string; tone: News["tone"] } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const say = useCallback((text: string, tone: News["tone"] = "green") => {
    clearTimeout(timer.current);
    setToast({ text, tone });
    timer.current = setTimeout(() => setToast(null), 8_000);
  }, []);

  return (
    <ToastContext value={say}>
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:z-30 focus:bg-white focus:p-3">
        Skip to the page
      </a>
      <div className="min-h-dvh lg:pl-[212px]">
        <aside className="fixed inset-y-0 left-0 hidden w-[212px] flex-col gap-5 bg-navy px-3 py-5 text-white lg:flex">
          <span className="px-3 text-[20px] font-bold">Holdfast</span>
          <nav aria-label="Main" className="grid gap-[3px]">
            {PAGES.map(([href, label, , icon]) => (
              <Link
                key={href}
                href={href}
                aria-current={path === href ? "page" : undefined}
                className={`flex min-h-11 items-center gap-[11px] rounded-md px-3 ${path === href ? "bg-navy-on font-bold" : "font-medium text-navy-text hover:text-white"}`}
              >
                <Icon name={icon} size={19} />
                {label}
              </Link>
            ))}
          </nav>
        </aside>
        <main id="main" className="mx-auto max-w-[1320px] px-3 pt-3 pb-28 sm:px-6 sm:pt-[18px] lg:pb-7">
          {children}
        </main>
      </div>
      <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-10 grid grid-cols-4 border-t border-line bg-white pb-[env(safe-area-inset-bottom)] lg:hidden">
        {PAGES.map(([href, , short, icon]) => (
          <Link
            key={href}
            href={href}
            aria-current={path === href ? "page" : undefined}
            className={`flex min-h-[58px] flex-col items-center justify-center gap-0.5 text-xs ${path === href ? "font-bold text-ink shadow-[inset_0_3px_0_var(--color-navy)]" : "text-soft"}`}
          >
            <Icon name={icon} size={20} />
            {short}
          </Link>
        ))}
      </nav>
      <div role="status" className="pointer-events-none fixed inset-x-3 bottom-[72px] z-30 flex justify-center lg:bottom-6 lg:left-[224px]">
        {toast && (
          <div className="pointer-events-auto flex max-w-[560px] items-center gap-3 rounded-[9px] bg-ink py-1.5 pr-1.5 pl-3 text-white shadow-[0_6px_20px_rgba(24,34,47,.28)]">
            <span className={`flex size-[26px] flex-none items-center justify-center rounded-[6px] ${{ green: "bg-green", amber: "bg-amber text-ink", red: "bg-red" }[toast.tone]}`}>
              <Icon name={({ green: "check", amber: "clock", red: "alert" } as const)[toast.tone]} size={17} weight={2.2} />
            </span>
            <span className="font-semibold">{toast.text}</span>
            <button type="button" aria-label="Dismiss" onClick={() => setToast(null)} className="flex size-11 flex-none items-center justify-center">
              <Icon name="x" />
            </button>
          </div>
        )}
      </div>
    </ToastContext>
  );
}

export function PageHead({ title, note, lostAt, children }: { title: string; note?: ReactNode; lostAt?: string | null; children?: ReactNode }) {
  return (
    <>
      <header className="mb-3 flex min-h-11 flex-wrap items-center gap-x-3.5 gap-y-2 sm:mb-4">
        <h1 className="text-[22px] leading-tight font-bold">{title}</h1>
        {note && <span className="text-soft">{note}</span>}
        {children}
      </header>
      {lostAt && (
        <p role="alert" className="mb-3 rounded-md border border-amber-line bg-amber-tint px-4 py-2.5 text-amber-text">
          This page can’t reach Holdfast right now, so it may be out of date. It keeps trying by itself.
        </p>
      )}
    </>
  );
}
