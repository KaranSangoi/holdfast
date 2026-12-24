import { type Db, pool, row, rows, transaction } from "@/lib/db";
import { type Mode, setMode, setReceiver } from "./controls";
import { order, orderNumber, sample, someone } from "./samples";
import { queue, type ToSend } from "./sender";

export const TEST_NAMES = ["store-down", "rush", "one-app-down", "repeat", "we-are-down", "doubtful", "long-outage"] as const;
export type TestName = (typeof TEST_NAMES)[number];

export type Run = { id: number; workspace_id: string; test: TestName; step: number; waited: number; run_next: boolean };

/** What really happened to a run's updates, read from our tables and from what the test apps say they got. */
type Facts = {
  asked: number; // different updates put on the sender's list
  sends: number; // including repeats of the same one
  sent: number;
  saved: number;
  missed: number;
  repeats: number;
  needs: number;
  store: number; // different updates the test store has
  storeTwice: number;
  email: number;
  emailTwice: number;
  seconds: number; // from the first to the last one saved
};

const facts = async (run: Run) =>
  (await row<Facts>(
    `with mine as (select source, external_id, count(*) sends, count(accepted) sent from sender_events where run_id = $1 group by 1, 2),
       ours as (select e.* from events e join mine m using (source, external_id) where e.workspace_id = $2),
       got as (select a.name, t.times from test_orders t join apps a on a.id = t.app_id join mine m using (external_id) where a.workspace_id = $2)
     select (select count(*) from mine) asked, (select coalesce(sum(sends), 0)::int from mine) sends, (select coalesce(sum(sent), 0)::int from mine) sent,
       (select count(*) from ours where received_at is not null) saved, (select count(*) from ours where received_at is null) missed,
       (select coalesce(sum(repeats), 0)::int from ours) repeats, (select count(*) from ours where status = 'needs') needs,
       (select count(*) from got where name = 'Test store') store, (select count(*) from got where name = 'Test store' and times > 1) "storeTwice",
       (select count(*) from got where name = 'Test email') email, (select count(*) from got where name = 'Test email' and times > 1) "emailTwice",
       (select coalesce(extract(epoch from max(received_at) - min(received_at)), 0)::float from ours) seconds`,
    [run.id, run.workspace_id],
  ))!;

type Next = "wait" | "next" | { passed: boolean; result: string };
type Step = (run: Run) => Promise<Next>;

const spread = (n: number, everyMs: number, make: () => ToSend): ToSend[] => Array.from({ length: n }, (_, i) => ({ ...make(), at: new Date(Date.now() + i * everyMs) }));
const send = (n: number, everyMs: number, kind: "mixed" | "order" = "mixed"): Step => async (run) => {
  await queue(pool, run.workspace_id, spread(n, everyMs, () => sample(kind)), { run: run.id });
  return "next";
};
const turn = (name: string, mode: Mode): Step => async (run) => {
  await setMode(pool, run.workspace_id, name, mode);
  return "next";
};
const pause = (seconds: number): Step => async (run) => (run.waited >= seconds ? "next" : "wait");
const until = (ready: (f: Facts, run: Run) => boolean): Step => async (run) => (ready(await facts(run), run) ? "next" : "wait");
const isDown = (name: string): Step => async (run) =>
  (await row("select 1 from apps where workspace_id = $1 and name = $2 and state = 'down'", [run.workspace_id, name])) ? "next" : "wait";
const judge = (check: (f: Facts) => { passed: boolean; result: string }): Step => async (run) => check(await facts(run));

const STORE = "Test store";
const EMAIL = "Test email";
const everywhere = (f: Facts) => f.store === f.asked && f.email === f.asked;
const onceEach = (f: Facts) => everywhere(f) && f.storeTwice === 0 && f.emailTwice === 0;

/** Each test is a list of steps. A step says "wait" until it's done, so a restart picks up at the same place. */
export const TESTS: Record<TestName, Step[]> = {
  "store-down": [
    turn(STORE, "down"),
    send(12, 300),
    until((f) => f.sent === f.asked && f.email === f.asked),
    isDown(STORE),
    pause(4),
    turn(STORE, "ok"),
    until(everywhere),
    judge((f) => ({ passed: onceEach(f), result: `All ${f.store} reached the store after it came back. None twice.` })),
  ],
  rush: [
    send(100, 100),
    until((f) => f.sent === f.asked),
    judge((f) => (f.saved === f.asked ? { passed: true, result: "" } : { passed: false, result: `Only ${f.saved} of ${f.asked} were saved.` })),
    until(everywhere),
    judge((f) => ({ passed: onceEach(f), result: `${f.saved} of ${f.asked} saved in ${f.seconds.toFixed(1)} seconds. Every one reached both apps, none twice.` })),
  ],
  "one-app-down": [
    turn(EMAIL, "down"),
    send(6, 300),
    until((f) => f.sent === f.asked && f.store === f.asked),
    isDown(EMAIL),
    async (run) => {
      const f = await facts(run);
      return f.email === 0 ? "next" : { passed: false, result: `The email app got ${f.email} while it was down.` };
    },
    pause(3),
    turn(EMAIL, "ok"),
    until(everywhere),
    judge((f) => ({ passed: onceEach(f), result: `The store got all ${f.store} without waiting. Email got its ${f.email} once it was back.` })),
  ],
  repeat: [
    async (run) => {
      const one = order(new Date(), someone());
      await queue(pool, run.workspace_id, [0, 800, 1600].map((ms) => ({ ...one, at: new Date(Date.now() + ms) })), { run: run.id });
      return "next";
    },
    until((f) => f.sent === f.sends),
    until(everywhere),
    judge((f) => ({ passed: onceEach(f) && f.saved === 1 && f.repeats === 2, result: `Sent ${f.sends} times, saved once, and the store got it once.` })),
  ],
  "we-are-down": [
    async (run) => (await setReceiver(run.workspace_id, false), "next"),
    send(8, 300),
    until((f) => f.sent === f.sends),
    async (run) => {
      const f = await facts(run);
      return f.saved === 0 ? "next" : { passed: false, result: `${f.saved} were saved while Holdfast was off.` };
    },
    pause(3),
    async (run) => (await setReceiver(run.workspace_id, true), "next"),
    until((f) => everywhere(f) || f.missed === f.asked),
    judge((f) =>
      f.missed === f.asked
        ? { passed: true, result: `Found all ${f.missed} it had missed. They’re waiting for your OK, as you asked in Connections.` }
        : { passed: onceEach(f), result: `Missed ${f.asked} while it was off, then found and delivered all ${f.store} by itself.` },
    ),
  ],
  doubtful: [
    turn(STORE, "down"),
    async (run) => {
      const now = Date.now();
      const twice = someone();
      const byHand = someone();
      // The same customer pays again 4 minutes later, because the page never said thank you.
      const items: ToSend[] = [
        ...Array.from({ length: 3 }, () => sample("stock")),
        order(new Date(now - 6 * 60_000), twice),
        order(new Date(now - 2 * 60_000), twice),
        order(new Date(now), { ...byHand, quantity: 5 }),
      ];
      const typed = items[5]!;
      await queue(pool, run.workspace_id, items.map((i, n) => ({ ...i, at: new Date(now + n * 300) })), { run: run.id });
      // Someone at the store gives up waiting and types that last order in.
      await pool.query(
        `insert into test_orders (app_id, order_no, customer, email, amount) select id, $3, $4, $5, $6 from apps where workspace_id = $1 and name = $2`,
        [run.workspace_id, STORE, orderNumber(), typed.customer, typed.email, typed.amount],
      );
      return "next";
    },
    until((f) => f.sent === f.asked && f.email === f.asked),
    isDown(STORE),
    pause(3),
    turn(STORE, "ok"),
    until((f) => f.store + f.needs === f.asked),
    judge((f) => ({ passed: f.needs === 2 && f.storeTwice === 0, result: `${f.store} recovered. ${f.needs} may be double orders, so they’re held for you on Overview.` })),
  ],
  "long-outage": [
    async (run) => {
      const HOURS = 2;
      const N = 40;
      const start = Date.now() - HOURS * 3_600_000;
      await setReceiver(run.workspace_id, false, new Date(start));
      const items = Array.from({ length: N }, (_, i) => ({ ...sample("mixed", new Date(start + ((i + 0.5) * HOURS * 3_600_000) / N)), at: new Date(Date.now() + i * 40) }));
      await queue(pool, run.workspace_id, items, { run: run.id });
      return "next";
    },
    until((f) => f.sent === f.sends),
    async (run) => (await setReceiver(run.workspace_id, true), "next"),
    until((f) => f.missed === f.asked || everywhere(f)),
    judge((f) =>
      f.missed === f.asked
        ? { passed: f.store === 0, result: `Found all ${f.missed}. Nothing was sent without asking. Go to Overview and get them back.` }
        : { passed: onceEach(f), result: `Found all ${f.asked} and got them back by itself, because you told it to wait longer before asking.` },
    ),
  ],
};

const TIME_LIMIT = 120;

export async function startTest(db: Db, workspaceId: string, test: TestName, runNext: boolean) {
  await db.query("delete from lab_runs where workspace_id = $1 and test = $2 and finished_at is not null", [workspaceId, test]);
  await db.query("insert into lab_runs (workspace_id, test, run_next) values ($1, $2, $3) on conflict do nothing", [workspaceId, test, runNext]);
}

/** Puts every switch back, however the test ended. */
async function tidy(run: Run) {
  await pool.query("delete from sender_events where run_id = $1 and sent_at is null", [run.id]);
  for (const name of [STORE, EMAIL]) await setMode(pool, run.workspace_id, name, "ok");
  await setReceiver(run.workspace_id, true);
}

export async function stopTest(workspaceId: string) {
  const run = await row<Run>("update lab_runs set finished_at = now(), run_next = false where workspace_id = $1 and finished_at is null returning *", [workspaceId]);
  if (run) await tidy(run);
}

/** Moves every running test on by as many steps as are ready. */
export async function moveTestsOn() {
  const running = await rows<Run & { age: number }>(
    `select id, workspace_id, test, step, run_next, extract(epoch from now() - step_at)::float waited, extract(epoch from now() - started_at)::float age
     from lab_runs where finished_at is null`,
  );
  await Promise.all(
    running.map(async (run) => {
      if (run.age > TIME_LIMIT) {
        const f = await facts(run);
        return finish(run, false, `Stopped after ${TIME_LIMIT / 60} minutes. ${f.saved} of ${f.asked} saved, ${f.store} reached the store, ${f.email} reached email.`);
      }
      const step = TESTS[run.test][run.step];
      if (!step) return;
      const next = await step(run);
      if (next === "wait") return;
      if (next === "next" || (next.passed && run.step < TESTS[run.test].length - 1))
        await pool.query("update lab_runs set step = step + 1, step_at = now() where id = $1 and step = $2", [run.id, run.step]);
      else await finish(run, next.passed, next.result);
    }),
  );
}

async function finish(run: Run, passed: boolean, result: string) {
  await tidy(run);
  await transaction(async (db) => {
    const done = await row("update lab_runs set finished_at = now(), passed = $2, result = $3 where id = $1 and finished_at is null returning id", [run.id, passed, result], db);
    const following = TEST_NAMES[TEST_NAMES.indexOf(run.test) + 1];
    if (done && run.run_next && following) await startTest(db, run.workspace_id, following, true);
  });
}
