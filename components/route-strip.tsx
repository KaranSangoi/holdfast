import { SOURCE_LABEL, SOURCES } from "@/lib/sources";
import type { Today } from "@/lib/view";
import { Chip, Icon } from "./ui";
import { when } from "./words";

const cell = (bad?: boolean) => `flex min-h-10 items-center gap-2 rounded-md py-1 pr-1.5 pl-2.5 ${bad ? "border-2 border-red bg-red-tint" : "border border-line bg-white"}`;

function Link({ broken }: { broken: boolean }) {
  return (
    <span className={`flex items-center justify-center py-1 md:pt-7 md:pb-0 ${broken ? "text-red-text" : "text-green"}`}>
      <Icon name={broken ? "x" : "send"} size={22} weight={2.8} className={broken ? "" : "max-md:rotate-90"} />
      <span className="sr-only">{broken ? "not getting through to" : "gets through to"}</span>
    </span>
  );
}

/** Shows which link in the chain is broken, so the problem has a place and not just a message. */
export function RouteStrip({ today: t }: { today: Today }) {
  const stuckAtUs = !t.receiverOn || t.counts.missed > 0;
  const down = t.apps.filter((a) => a.state === "down");
  const saved = t.counts.all - t.counts.missed;
  const total = SOURCES.reduce((sum, s) => sum + t.sent[s], 0);
  const compared = t.comparing ? "Comparing lists now" : t.comparedAt ? `Compared at ${when(t.comparedAt, t.now)}: ${t.counts.missed ? `${t.counts.missed} missing` : "nothing missing"}` : "We compare lists once a day, and after any outage";
  const tick = <Icon name="check" size={17} weight={2.4} className="text-green" />;
  return (
    <section aria-label="Where updates are getting to" className="rounded-lg border border-line bg-white px-3.5 pt-3.5 pb-4 md:px-[18px]">
      <div className="grid gap-x-3 md:grid-cols-[minmax(0,1fr)_26px_minmax(0,1.2fr)_26px_minmax(0,1.1fr)]">
        <div>
          <span className="mb-[7px] block text-sm text-soft">Sent by</span>
          <div className="hidden gap-1.5 md:grid">
            {SOURCES.map((s) => (
              <div key={s} className={cell()}>
                {tick}
                <span className="font-semibold">{SOURCE_LABEL[s]}</span>
                <span className="ml-auto pr-1.5 text-sm text-soft">{t.sent[s].toLocaleString("en-IN")} sent</span>
              </div>
            ))}
          </div>
          <div className={`${cell()} md:hidden`}>
            {tick}
            <span className="font-semibold">Stripe, Shopify, GitHub</span>
            <span className="ml-auto pr-1 text-sm text-soft">{total.toLocaleString("en-IN")} sent</span>
          </div>
        </div>
        <Link broken={stuckAtUs} />
        <div className="flex flex-col">
          <span className="mb-[7px] hidden text-sm text-soft md:block">Saved by us</span>
          <div className="flex flex-1 flex-col justify-center">
            <div className={cell(stuckAtUs)}>
              <Icon name={stuckAtUs ? "x" : "check"} size={17} weight={2.4} className={stuckAtUs ? "text-red" : "text-green"} />
              <span className="font-semibold">Holdfast</span>
              <span className="ml-auto pr-1 text-sm text-soft">{saved.toLocaleString("en-IN")} saved</span>
              {!t.receiverOn ? <Chip tone="red" icon="x" solid>Off</Chip> : t.counts.missed ? <Chip tone="red" icon="x" solid>{t.counts.missed} missed</Chip> : t.counts.needs ? <Chip tone="red" icon="alert">{t.counts.needs} held</Chip> : null}
            </div>
            <span className="mt-2 text-center text-sm text-balance text-soft">{compared}</span>
          </div>
        </div>
        <Link broken={t.apps.length > 0 && down.length === t.apps.length} />
        <div>
          <span className="mb-[7px] hidden text-sm text-soft md:block">Delivered to</span>
          <div className="grid gap-1.5">
            {t.apps.map((a) => (
              <div key={a.id} className={cell(a.state === "down")}>
                <span className="mr-auto min-w-0 truncate font-semibold">{a.name}</span>
                {a.waiting > 0 && <span className="text-sm whitespace-nowrap text-soft">{a.waiting.toLocaleString("en-IN")} waiting</span>}
                {a.state === "down" ? <Chip tone="red" icon="x" solid>Down</Chip> : a.catchingUp ? <Chip tone="blue" icon="send">Catching up</Chip> : <Chip tone="green" icon="check">Working</Chip>}
              </div>
            ))}
            {!t.apps.length && <p className="text-soft">No apps connected yet.</p>}
          </div>
        </div>
      </div>
    </section>
  );
}
