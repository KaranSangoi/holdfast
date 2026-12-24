import type { ReactNode } from "react";
import type { Tone } from "@/lib/view";
import { Icon, type IconName } from "./ui";

export type BannerContent = {
  tone: Tone;
  loud?: boolean; // solid colour: something is wrong right now
  icon: IconName;
  title: string;
  text: string;
  progress?: number;
  actions?: { label: string; onPress: () => void; busy?: boolean; second?: boolean }[];
};

const LOUD: Partial<Record<Tone, [box: string, icon: string]>> = {
  red: ["border-red bg-red text-white", "bg-white text-red"],
  amber: ["border-amber bg-amber text-ink", "bg-ink text-amber"],
};
const CALM: Record<Tone, [box: string, icon: string]> = {
  red: ["border-red-line bg-red-tint", "bg-red text-white"],
  amber: ["border-amber-line bg-amber-tint", "bg-amber text-ink"],
  blue: ["border-blue-line bg-blue-tint", "bg-blue text-white"],
  green: ["border-green-line bg-green-tint", "bg-green text-white"],
  grey: ["border-line bg-white", "bg-navy text-white"],
};

/** The first thing anyone reads: is something wrong, and what do I do. */
export function Banner({ tone, loud, icon, title, text, progress, actions = [] }: BannerContent) {
  const [box, mark] = (loud && LOUD[tone]) || CALM[tone];
  const onRed = loud && tone === "red";
  return (
    <section aria-live="polite" className={`flex flex-wrap items-center gap-x-4 gap-y-3.5 rounded-lg border px-4 sm:px-5 ${loud ? "py-[18px]" : "py-3.5"} ${box}`}>
      <span className={`flex flex-none items-center justify-center rounded-lg ${loud ? "size-11" : "size-9"} ${mark}`}>
        <Icon name={icon} size={24} weight={2} />
      </span>
      <div className="min-w-0 flex-[1_1_210px]">
        <h2 className={`leading-tight text-balance ${loud ? "text-[22px] sm:text-[24px]" : "text-[20px]"}`}>{title}</h2>
        <p className="mt-[3px] leading-[1.4] text-pretty">{text}</p>
      </div>
      {actions.length > 0 && (
        <div className="flex w-full flex-wrap gap-2 sm:w-auto">
          {actions.map((a) => (
            <button
              key={a.label}
              type="button"
              disabled={a.busy}
              onClick={a.onPress}
              className={`min-h-11 flex-auto rounded-md px-4 text-center font-bold disabled:opacity-60 sm:flex-none ${
                a.second ? `border ${onRed ? "border-white" : "border-ink"}` : onRed ? "bg-white text-red-text" : "bg-ink text-white"
              }`}
            >
              {a.label}
            </button>
          ))}
        </div>
      )}
      {progress !== undefined && (
        <div role="progressbar" aria-label="How much is done" aria-valuenow={Math.round(progress * 100)} aria-valuemin={0} aria-valuemax={100} className="h-2 w-full overflow-hidden rounded-[4px] bg-[#c3d4f5]">
          <span className="block h-full rounded-[4px] bg-blue transition-[width] duration-300 ease-linear" style={{ width: `${Math.round(progress * 100)}%` }} />
        </div>
      )}
    </section>
  );
}

/** After an outage the good news and the work left are two different things, so they get two boxes. */
export function ResultPair({ recovered, recoveredText, needs, needsText, onRecovered, onNeeds }: { recovered: number; recoveredText: string; needs: number; needsText: string; onRecovered: () => void; onNeeds: () => void }) {
  const half = (box: string, mark: string, icon: IconName, title: string, text: string, onPress: () => void, end?: ReactNode) => (
    <button type="button" onClick={onPress} className={`flex flex-[1_1_300px] items-center gap-4 rounded-lg border px-5 py-4 text-left ${box}`}>
      <span className={`flex size-11 flex-none items-center justify-center rounded-lg ${mark}`}>
        <Icon name={icon} size={24} weight={2.1} />
      </span>
      <span className="flex-1">
        <span className="block text-[22px] leading-tight font-bold sm:text-[24px]">{title}</span>
        <span className="mt-[3px] block leading-[1.4]">{text}</span>
      </span>
      {end}
    </button>
  );
  return (
    <section aria-live="polite" aria-label="Result of the outage" className="flex flex-wrap gap-3">
      {half("order-2 border-green-line bg-green-tint sm:order-1", "bg-green text-white", "check", `${recovered.toLocaleString("en-IN")} recovered`, recoveredText, onRecovered)}
      {half("order-1 border-red bg-red text-white sm:order-2", "bg-white text-red", "alert", `${needs.toLocaleString("en-IN")} ${needs === 1 ? "needs" : "need"} your attention`, needsText, onNeeds, <Icon name="next" size={22} weight={2.2} />)}
    </section>
  );
}
