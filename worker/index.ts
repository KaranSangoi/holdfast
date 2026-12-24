import { claimSlips, deliver, freeStuckSlips } from "@/engine/deliver";
import { checkDownApps, finishOutages, labelKept, remind } from "@/engine/outages";
import { compareDue, compareEveryoneSince } from "@/engine/compare";
import { sendMessages } from "@/engine/messages";
import { claimDue, sendDue } from "@/lab/sender";
import { moveTestsOn } from "@/lab/tests";
import { pool, row } from "@/lib/db";

const GONE_AFTER_SECONDS = 60;
const inFlight = new Set<Promise<unknown>>();
let stopping = false;

/** Runs a job again and again. One failing job never stops the others. */
function every(ms: number, name: string, job: () => Promise<unknown>) {
  let failing = false;
  void (async () => {
    while (!stopping) {
      try {
        await job();
        if (failing) console.log(`${name}: working again`);
        failing = false;
      } catch (error) {
        if (!failing) console.error(`${name}:`, error instanceof Error ? error.message : error);
        failing = true;
      }
      await new Promise((r) => setTimeout(r, failing ? 2_000 : ms));
    }
  })();
}

function track(job: Promise<unknown>) {
  const tracked = job.catch((error) => console.error("send:", error instanceof Error ? error.message : error)).finally(() => inFlight.delete(tracked));
  inFlight.add(tracked);
}

/**
 * Knocks on our own front door. That door needs both the website and the database to be up,
 * so a gap between two good knocks is how long senders couldn't reach us.
 */
async function knock() {
  const reply = await fetch(new URL("/api/health", process.env.APP_URL), { signal: AbortSignal.timeout(8_000), cache: "no-store" }).catch(() => undefined);
  if (!reply?.ok) return;
  const last = await row<{ at: Date; gap: number }>("select at, extract(epoch from now() - at)::float gap from beats where name = 'front door'");
  if (last && last.gap > GONE_AFTER_SECONDS) {
    console.log(`Holdfast could not be reached for ${Math.round(last.gap)} seconds. Comparing every list.`);
    await compareEveryoneSince(last.at);
  }
  await pool.query("insert into beats (name) values ('front door') on conflict (name) do update set at = now()");
}

every(200, "deliver", async () => {
  if (inFlight.size < 200) for (const slip of await claimSlips()) track(deliver(slip));
});
every(500, "check apps that are down", async () => {
  await labelKept();
  await checkDownApps();
});
every(100, "test sender", async () => {
  if (inFlight.size < 200) for (const due of await claimDue(20)) track(sendDue(due));
});
every(700, "tests", moveTestsOn);
every(1_000, "outages", finishOutages);
every(1_000, "compare", compareDue);
every(2_000, "messages", sendMessages);
every(5_000, "stuck slips", freeStuckSlips);
every(10_000, "knock", knock);
every(30_000, "reminders", remind);
every(3_600_000, "old visitors", () => pool.query("delete from workspaces where seen_at < now() - interval '30 days'"));

console.log("Worker started");

/** On a new release, finish what's being sent and take nothing new. */
for (const signal of ["SIGTERM", "SIGINT"] as const)
  process.on(signal, async () => {
    if (stopping) process.exit(1);
    stopping = true;
    await Promise.race([Promise.allSettled(inFlight), new Promise((r) => setTimeout(r, 12_000))]);
    process.exit(0);
  });
