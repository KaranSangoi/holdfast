"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { type ReactNode, useCallback, useEffect } from "react";

/** The open update lives in the address, so Back closes it and the link can be sent to a teammate in the same space. */
export function useOpenEvent() {
  const path = usePathname();
  const id = useSearchParams().get("event");
  const open = useCallback(
    (next: string) => (id ? window.history.replaceState(null, "", `${path}?event=${next}`) : window.history.pushState({ opened: true }, "", `${path}?event=${next}`)),
    [id, path],
  );
  const close = useCallback(() => {
    const row = id && document.getElementById(`row-${id}`);
    window.history.replaceState(null, "", path);
    // Put the keyboard back where it was.
    if (row) requestAnimationFrame(() => row.focus());
  }, [id, path]);

  useEffect(() => {
    if (!id) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [id, close]);
  return { id, open, close };
}

/** Beside the list on a laptop, over it on a phone. */
export function SidePanel({ open, label, children }: { open: boolean; label: string; children: ReactNode }) {
  useEffect(() => {
    if (!open || window.matchMedia("(min-width: 1024px)").matches) return;
    document.body.style.overflow = "hidden";
    return () => void (document.body.style.overflow = "");
  }, [open]);
  if (!open) return null;
  return (
    <div role="region" aria-label={label} className="fixed inset-0 z-20 overflow-y-auto bg-white min-w-0 lg:static lg:z-auto lg:overflow-visible lg:bg-transparent">
      {children}
    </div>
  );
}
