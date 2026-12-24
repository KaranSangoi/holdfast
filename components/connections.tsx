"use client";

import { useRouter } from "next/navigation";
import { type FormEvent, type ReactNode, useId, useState } from "react";
import { type AppErrors, type AppInput, removeApp, saveApp, saveMessageUrl, saveSourceSecret } from "@/app/actions";
import type { AppCard, Connections, SourceCard } from "@/lib/connections-view";
import { SOURCE_LABEL } from "@/lib/sources";
import { copy, useAct, useReady, useSay } from "./live";
import { AskFirst } from "./outage-panels";
import { PageHead } from "./shell";
import { Skeleton } from "./skeleton";
import { Button, Card, Chip, FIELD, Icon } from "./ui";
import { updates, when } from "./words";

const WHERE: Record<SourceCard["name"], string> = {
  stripe: "In Stripe, open Developers, then Webhooks, and add this address. Stripe then shows you a signing secret. Paste it below.",
  shopify: "In Shopify, open Settings, Notifications, then Webhooks, and add this address. The signing secret is at the bottom of that page. Paste it below.",
  github: "In your GitHub project, open Settings, then Webhooks, and add this address. Choose application/json, and paste the secret below into its Secret box.",
};

/** What each sender does on its own when we can't be reached. Said plainly, because it decides how safe a real gap is. */
const IF_WE_ARE_DOWN: Record<SourceCard["name"], string> = {
  stripe: "If Holdfast is down, Stripe keeps trying by itself for up to 3 days.",
  shopify: "If Holdfast is down, Shopify keeps trying by itself for a few hours.",
  github: "If Holdfast is down, GitHub doesn’t try again by itself. You’d send those again from its Webhooks page.",
};

export function ConnectionsPage({ data }: { data: Connections }) {
  const ready = useReady();
  const router = useRouter();
  const again = () => router.refresh();
  const say = useSay();
  const [adding, setAdding] = useState(false);
  if (!ready) return <Skeleton title="Connections" />;
  const now = new Date().toISOString();

  return (
    <>
      <PageHead title="Connections" note="Who sends updates, and where they go" />
      <div className="grid items-start gap-3 sm:gap-[18px] lg:grid-cols-2">
        <div className="grid min-w-0 gap-3 sm:gap-[18px]">
          <Card title="Sent to us by">
            {data.sources.map((s) => (
              <Source key={s.name} source={s} now={now} onChange={again} />
            ))}
          </Card>
          <Card className="p-[18px]">
            <AskFirst minutes={data.askAfterMinutes} onSaved={again} bare />
          </Card>
          <Card title="Open this on your phone">
            <div className="grid gap-3 p-[18px]">
              <p className="text-soft">This link opens the same updates on another device. Anyone with it can see and change them, so share it with care.</p>
              <Button icon="copy" onClick={() => copy(data.phoneLink, say, "Copied the link.")}>
                Copy the link
              </Button>
            </div>
          </Card>
        </div>
        <div className="grid min-w-0 gap-3 sm:gap-[18px]">
          <Card
            title="Delivered to"
            aside={
              !adding && (
                <Button icon="plus" onClick={() => setAdding(true)}>
                  Add an app
                </Button>
              )
            }
          >
            {adding && (
              <div className="border-b border-line bg-pick p-[18px]">
                <AppForm onDone={() => (setAdding(false), again())} onCancel={() => setAdding(false)} />
              </div>
            )}
            {data.apps.map((a) => (
              <App key={a.id} app={a} onChange={again} />
            ))}
          </Card>
          <Card title="Messages">
            <div className="grid gap-4 border-b border-line p-[18px]">
              <MessageUrl value={data.messageUrl} onChange={again} />
            </div>
            {data.messages.length ? (
              <ul>
                {data.messages.map((m) => (
                  <li key={m.id} className="flex gap-3 border-b border-line px-[18px] py-3 last:border-b-0">
                    <span className="w-[106px] flex-none">
                      <Chip tone={m.tone} icon={m.tone === "green" ? "check" : m.tone === "amber" ? "clock" : "alert"}>
                        {m.tone === "green" ? "Solved" : m.tone === "amber" ? "Heads up" : "Needs you"}
                      </Chip>
                    </span>
                    <span className="min-w-0 flex-1">
                      {m.body}
                      <span className="block text-sm text-soft">
                        {when(new Date(m.at).toISOString(), now)}
                        {m.sent ? ", sent to your chat" : ""}
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="px-[18px] py-4 text-soft">No messages yet. You get one when an app stops, one if it’s still down after 15 minutes, and one when it’s over. Never one per update.</p>
            )}
          </Card>
        </div>
      </div>
    </>
  );
}

function Field({ label, hint, error, children }: { label: string; hint?: string; error?: string; children: (props: { id: string; "aria-describedby"?: string; "aria-invalid"?: true }) => ReactNode }) {
  const id = useId();
  const about = error || hint ? `${id}-about` : undefined;
  return (
    <div className="grid gap-1.5">
      <label htmlFor={id} className="font-semibold">
        {label}
      </label>
      {children({ id, "aria-describedby": about, ...(error ? { "aria-invalid": true as const } : {}) })}
      {about && (
        <span id={about} className={`text-sm ${error ? "font-semibold text-red-text" : "text-soft"}`}>
          {error ?? hint}
        </span>
      )}
    </div>
  );
}

function CopyLine({ label, value, secret }: { label: string; value: string; secret?: boolean }) {
  const say = useSay();
  const [shown, setShown] = useState(!secret);
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-1.5">
      <span className="font-semibold">{label}</span>
      <div className="flex min-h-11 items-center rounded-md border border-line bg-head pl-3">
        <code className="min-w-0 flex-1 overflow-x-auto py-2 font-mono text-xs whitespace-nowrap">{shown ? value : "•".repeat(24)}</code>
        {secret && (
          <button type="button" onClick={() => setShown(!shown)} className="min-h-11 px-3 text-sm font-semibold">
            {shown ? "Hide" : "Show"}
          </button>
        )}
        <button type="button" aria-label={`Copy ${label.toLowerCase()}`} onClick={() => copy(value, say, `${label} copied.`)} className="flex size-11 flex-none items-center justify-center">
          <Icon name="copy" />
        </button>
      </div>
    </div>
  );
}

function Fold({ label, children }: { label: string; children: ReactNode }) {
  return (
    <details className="group">
      <summary className="flex min-h-11 list-none items-center gap-1 font-semibold [&::-webkit-details-marker]:hidden">
        {label}
        <Icon name="fold" className="group-open:rotate-180" />
      </summary>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-3.5 pb-2">{children}</div>
    </details>
  );
}

function Source({ source: s, now, onChange }: { source: SourceCard; now: string; onChange: () => void }) {
  const { busy, act } = useAct(onChange);
  const [secret, setSecret] = useState("");
  const name = SOURCE_LABEL[s.name];
  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (await act("save", () => saveSourceSecret(s.name, secret))) setSecret("");
  };
  return (
    <div className="border-b border-line px-[18px] pt-3.5 pb-1.5 last:border-b-0">
      <div className="flex min-h-[26px] flex-wrap items-center justify-between gap-2">
        <h3>{name}</h3>
        {s.lastAt ? (
          <Chip tone="green" icon="check">
            Last one at {when(new Date(s.lastAt).toISOString(), now)}
          </Chip>
        ) : (
          <Chip tone="grey" icon="minus">
            Nothing yet
          </Chip>
        )}
      </div>
      {s.rejected > 0 && (
        <p className="mt-2 rounded-md border border-red-line bg-red-tint px-3 py-2 text-sm text-red-text">
          We turned away {updates(s.rejected)} because the signature didn’t match. The secret below is probably not the one {name} uses.
        </p>
      )}
      <div className="mt-2.5">
        <CopyLine label={`${name} address`} value={s.url} />
      </div>
      <Fold label={`How to connect ${name}`}>
        <p className="text-soft">{WHERE[s.name]}</p>
        <CopyLine label="Secret in use" value={s.secret} secret />
        <form onSubmit={save} className="grid gap-1.5">
          <Field label={`${name}’s own signing secret`} hint="We check every update with it, so nobody can send you fake orders.">
            {(p) => (
              <div className="flex gap-2">
                <input {...p} type="password" autoComplete="off" value={secret} onChange={(e) => setSecret(e.target.value)} className={FIELD} />
                <Button type="submit" disabled={!!busy || !secret.trim()}>
                  Save
                </Button>
              </div>
            )}
          </Field>
        </form>
        <p className="text-sm text-soft">
          {IF_WE_ARE_DOWN[s.name]} Reading {name}’s own list to find missed updates isn’t connected yet. The test sender shows how that works.
        </p>
      </Fold>
    </div>
  );
}

function App({ app: a, onChange }: { app: AppCard; onChange: () => void }) {
  const { busy, act } = useAct(onChange);
  const [mode, setMode] = useState<"" | "edit" | "remove">("");
  return (
    <div className="border-b border-line px-[18px] py-3.5 last:border-b-0">
      <div className="flex min-h-[26px] flex-wrap items-center gap-2">
        <h3 className="mr-auto min-w-0 truncate">{a.name}</h3>
        {a.isTest && (
          <Chip tone="grey" icon="minus">
            Test app
          </Chip>
        )}
        {a.state === "down" ? <Chip tone="red" icon="x" solid>Down</Chip> : <Chip tone="green" icon="check">Working</Chip>}
      </div>
      {mode === "edit" ? (
        <div className="mt-3">
          <AppForm app={a} onDone={() => (setMode(""), onChange())} onCancel={() => setMode("")} />
        </div>
      ) : a.isTest ? (
        <p className="mt-1 text-sm text-soft">Lives inside Holdfast, for Try it out. {a.makesOrders ? "It can answer whether it has an order." : ""}</p>
      ) : (
        <>
          <p className="mt-1 text-sm text-soft [overflow-wrap:anywhere]">{a.url}</p>
          {mode === "remove" ? (
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <span className="font-semibold">{a.waiting ? `${updates(a.waiting)} still waiting for it won’t be sent. Remove ${a.name}?` : `Remove ${a.name}?`}</span>
              <Button disabled={!!busy} onClick={() => act("remove", () => removeApp(a.id))}>
                Yes, remove it
              </Button>
              <Button kind="quiet" onClick={() => setMode("")}>
                Cancel
              </Button>
            </div>
          ) : (
            <>
              <div className="-ml-2 flex flex-wrap">
                <Button kind="quiet" onClick={() => setMode("edit")}>
                  Change
                </Button>
                <Button kind="quiet" onClick={() => setMode("remove")}>
                  Remove
                </Button>
              </div>
              <Fold label="How this app can check it’s really us">
                <CopyLine label="Secret" value={a.secret} secret />
                <p className="text-sm text-soft">
                  We sign every update in the <code>holdfast-signature</code> header, the same way Stripe does: the time and the message, signed with this secret. The <code>holdfast-id</code> header stays the same if we ever send one twice.
                </p>
              </Fold>
            </>
          )}
        </>
      )}
    </div>
  );
}

function AppForm({ app, onDone, onCancel }: { app?: AppCard; onDone: () => void; onCancel: () => void }) {
  const say = useSay();
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<AppErrors>({});
  const [input, setInput] = useState<AppInput>({ name: app?.name ?? "", url: app?.url ?? "", lookupUrl: app?.lookupUrl ?? "", makesOrders: app?.makesOrders ?? false, skipsRepeats: app?.skipsRepeats ?? false });
  const set = (part: Partial<AppInput>) => setInput((old) => ({ ...old, ...part }));

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    setBusy(true);
    try {
      const result = await saveApp(app?.id ?? null, input);
      if ("errors" in result) {
        setErrors(result.errors);
        requestAnimationFrame(() => form.querySelector<HTMLElement>("[aria-invalid]")?.focus());
      } else {
        say(result.text, result.ok ? "green" : "red");
        if (result.ok) onDone();
      }
    } catch {
      say("That didn’t go through. Check your internet and try again.", "red");
    } finally {
      setBusy(false);
    }
  };

  const tick = (key: "makesOrders" | "skipsRepeats", label: string, hint: string) => (
    <label className="flex gap-3">
      <input type="checkbox" className="mt-0.5 size-5 flex-none accent-navy" checked={input[key]} onChange={(e) => set({ [key]: e.target.checked })} />
      <span>
        <span className="block font-semibold">{label}</span>
        <span className="block text-sm text-soft">{hint}</span>
      </span>
    </label>
  );

  return (
    <form onSubmit={submit} noValidate className="grid gap-4">
      <Field label="Name" error={errors.name}>
        {(p) => <input {...p} autoFocus value={input.name} onChange={(e) => set({ name: e.target.value })} placeholder="Store" className={FIELD} />}
      </Field>
      <Field label="Address to send updates to" error={errors.url}>
        {(p) => <input {...p} type="url" inputMode="url" value={input.url} onChange={(e) => set({ url: e.target.value })} placeholder="https://yourstore.com/webhooks" className={FIELD} />}
      </Field>
      {tick("makesOrders", "It creates orders", "After an outage we hold possible double orders for this app and ask you.")}
      {tick("skipsRepeats", "It skips an update it has already had", "Then it’s safe for us to send again when it never answered.")}
      <Field label="Address that answers “do you have this order?” (optional)" error={errors.lookupUrl} hint="We ask with the ID, order number, email and amount. It answers exact, similar or none. The README has an example.">
        {(p) => <input {...p} type="url" inputMode="url" value={input.lookupUrl} onChange={(e) => set({ lookupUrl: e.target.value })} className={FIELD} />}
      </Field>
      <div className="flex flex-wrap gap-2">
        <Button kind="main" type="submit" disabled={busy}>
          {app ? "Save" : "Add this app"}
        </Button>
        <Button kind="quiet" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

function MessageUrl({ value, onChange }: { value: string | null; onChange: () => void }) {
  const { busy, act } = useAct(onChange);
  const [url, setUrl] = useState("");
  if (value)
    return (
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span>
          <span className="block font-semibold">Sent to {new URL(value).hostname.includes("slack") ? "Slack" : "Discord"}</span>
          <span className="text-sm text-soft">You don’t need this page open to hear from us.</span>
        </span>
        <Button disabled={!!busy} onClick={() => act("off", () => saveMessageUrl(""))}>
          Turn off
        </Button>
      </div>
    );
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void act("save", () => saveMessageUrl(url));
      }}
    >
      <Field label="Slack or Discord webhook address" hint="Not set, so messages only show up here. Add it and we’ll reach you with this page closed.">
        {(p) => (
          <div className="flex gap-2">
            <input {...p} type="url" inputMode="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://hooks.slack.com/…" className={FIELD} />
            <Button type="submit" disabled={!!busy || !url.trim()}>
              Connect
            </Button>
          </div>
        )}
      </Field>
    </form>
  );
}
