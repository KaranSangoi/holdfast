import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { getBack } from "@/engine/compare";
import { claimSlips } from "@/engine/deliver";
import { setReceiver } from "@/lab/controls";
import { order, sample, someone } from "@/lab/samples";
import { queue } from "@/lab/sender";
import { pool, row, transaction } from "@/lib/db";
import { readEvent, readToday } from "@/lib/view";
import { openWorkspace } from "@/lib/workspace";
import { readLab } from "@/lib/lab-view";
import { readReport } from "@/lib/report";
import { TEAMS, writeReport } from "@/components/team-report";
import { arrive, compare, messages, setUp, slip, space, statuses, tearDown, turn, turnUntil } from "./helpers";

beforeAll(setUp);
afterAll(tearDown);

const many = (n: number) => Array.from({ length: n }, () => sample("mixed"));
const minutesAgo = (n: number) => new Date(Date.now() - n * 60_000);

describe("receiving", () => {
  test("a rush of 100 is all saved and delivered once to each app", async () => {
    const { id, apps } = await space("store", "email");
    const sent = many(100);
    const answers = await Promise.all(sent.map((s) => arrive(id, s)));
    expect(answers.every((a) => a.status === 200)).toBe(true);
    await turnUntil(() => apps.store!.got.length >= 100 && apps.email!.got.length >= 100);
    await turn();
    for (const app of [apps.store!, apps.email!]) {
      expect(app.got).toHaveLength(100);
      expect(new Set(app.got.map((g) => g.id)).size).toBe(100);
    }
    expect(await statuses(id)).toEqual({ ok: 100 });
  });

  test("the app gets exactly the bytes the sender sent", async () => {
    const { id, apps } = await space("store");
    const s = order(new Date(), someone());
    s.raw = s.raw.replace('"object":"event"', '"object" :  "event" , "note":"नमस्ते 👋"');
    await arrive(id, s);
    await turnUntil(() => apps.store!.got.length === 1);
    expect(apps.store!.got[0]!.body).toBe(s.raw);
  });

  test("the same update many times at once is saved and delivered once", async () => {
    const { id, apps } = await space("store");
    const s = sample("order");
    await Promise.all(Array.from({ length: 10 }, () => arrive(id, s)));
    for (let i = 0; i < 3; i++) await turn();
    expect(apps.store!.got).toHaveLength(1);
    expect((await row<{ repeats: number }>("select repeats from events where workspace_id = $1", [id]))!.repeats).toBe(9);
  });

  test("a wrong signature is turned away and counted, never saved", async () => {
    const { id } = await space("store");
    expect((await arrive(id, sample("order"), "wrong secret")).status).toBe(401);
    expect(await statuses(id)).toEqual({});
    expect((await row<{ rejected: number }>("select rejected from sources where workspace_id = $1 and name = 'stripe'", [id]))!.rejected).toBe(1);
  });

  test("if saving fails the sender hears an error, never OK", async () => {
    const { id } = await space("store");
    await pool.query("alter table events add constraint broken check (false) not valid");
    try {
      expect((await arrive(id, sample("order"))).status).toBe(503);
    } finally {
      await pool.query("alter table events drop constraint broken");
    }
    expect(await statuses(id)).toEqual({});
  });
});

describe("when an app is down", () => {
  test("its updates are kept, the app is left alone, and everything goes out when it's back", async () => {
    const { id, apps } = await space("store", "email");
    apps.store!.answer = () => 503;
    for (const s of many(30)) await arrive(id, s);
    await turnUntil(async () => apps.email!.got.length === 30 && (await statuses(id)).kept === 30);
    const triesWhileDown = apps.store!.seen;
    expect(triesWhileDown).toBeLessThan(30); // paused, not hammered

    apps.store!.answer = () => 200;
    await turnUntil(async () => (await statuses(id)).recovered === 30);
    expect(new Set(apps.store!.got.map((g) => g.id)).size).toBe(30);
    expect(apps.store!.got).toHaveLength(30);
    await turn();
    const said = await messages(id);
    expect(said).toHaveLength(2); // one when it stopped, one when it was over. Not thirty.
    expect(said[1]).toContain("30 updates recovered. Nothing for you to do.");
  });

  test("an app that keeps dropping has one outage, with all of its numbers together", async () => {
    const { id, apps } = await space("store");
    apps.store!.answer = () => 503;
    for (const s of many(20)) await arrive(id, s);
    await turnUntil(async () => (await statuses(id)).kept === 20);
    // Back for a moment, long enough for a few to get through, then gone again. Twice.
    for (const enough of [4, 9]) {
      apps.store!.answer = () => (apps.store!.got.length < enough ? 200 : 503);
      await turnUntil(async () => apps.store!.got.length >= enough && (await row<{ state: string }>("select state from apps where id = $1", [apps.store!.appId]))!.state === "down");
    }
    apps.store!.answer = () => 200;
    await turnUntil(() => apps.store!.got.length === 20);
    await turn();
    expect((await messages(id)).at(-1)).toContain("20 updates recovered");
    const all = await pool.query("select times from outages where workspace_id = $1", [id]);
    expect(all.rows).toEqual([{ times: 3 }]);
  });

  test("a slow app never holds up a healthy one", async () => {
    const { id, apps } = await space("store", "email");
    apps.store!.answer = () => "hang";
    for (const s of many(20)) await arrive(id, s);
    // Not waited for on purpose: the slow app is still being waited on.
    const busy: Promise<unknown>[] = [];
    const { deliver } = await import("@/engine/deliver");
    const start = Date.now();
    while (apps.email!.got.length < 20 && Date.now() - start < 5_000) {
      for (const s of await claimSlips()) busy.push(deliver(s));
      await new Promise((r) => setTimeout(r, 10));
    }
    expect(apps.email!.got).toHaveLength(20);
    expect(apps.store!.seen).toBeLessThanOrEqual(5);
    await Promise.all(busy);
  });

  test("one bad update doesn't stop the others, and ends up with a person", async () => {
    const { id, apps } = await space("store");
    const all = many(6);
    const bad = all[2]!.externalId;
    apps.store!.answer = (x) => (x === bad ? 500 : 200);
    for (const s of all) await arrive(id, s);
    await turnUntil(() => apps.store!.got.length === 5);
    // Other updates keep getting through, which shows the app itself is fine.
    for (let i = 0; i < 40 && (await slip(bad, apps.store!.appId))!.status !== "held"; i++) {
      await arrive(id, sample("stock"));
      await turn();
    }
    expect(await slip(bad, apps.store!.appId)).toMatchObject({ status: "held", held_for: "gave_up" });
  });

  test("an update the app says no to is handed over with the reason", async () => {
    const { id, apps } = await space("store");
    const s = sample("order");
    apps.store!.answer = () => 422;
    await arrive(id, s);
    for (let i = 0; i < 5; i++) await turn();
    expect(await slip(s.externalId, apps.store!.appId)).toMatchObject({ status: "held", held_for: "refused" });
    expect((await row<{ state: string }>("select state from apps where id = $1", [apps.store!.appId]))!.state).toBe("ok");
  });

  test("a worker that dies half way leaves nothing stuck", async () => {
    const { id, apps } = await space(["store", { skipsRepeats: true }]);
    await arrive(id, sample("order"));
    expect(await claimSlips()).toHaveLength(1); // taken, then the worker is gone
    await turn();
    expect(apps.store!.got).toHaveLength(0);
    await pool.query("update deliveries set lease_until = now() - interval '1 second'");
    await turnUntil(() => apps.store!.got.length === 1);
  });
});

describe("double orders", () => {
  test("no answer on a paid order: we look it up instead of guessing", async () => {
    const { id, apps } = await space(["store", { lookup: true, makesOrders: true }]);
    const s = sample("order");
    apps.store!.answer = (_, nth) => (nth === 1 ? "drop" : 200);
    apps.store!.lookup = (p) => ({ match: p.get("id") === s.externalId ? "exact" : "none" });
    await arrive(id, s);
    await turnUntil(async () => (await slip(s.externalId, apps.store!.appId))!.status === "arrived");
    expect(apps.store!.got).toHaveLength(0); // it was there already, so it was never sent again
  });

  test("no answer and no way to look it up: a person decides", async () => {
    const { id, apps } = await space("store");
    const s = sample("order");
    apps.store!.answer = () => "drop";
    await arrive(id, s);
    await turnUntil(async () => (await slip(s.externalId, apps.store!.appId))!.status === "held");
    expect(await slip(s.externalId, apps.store!.appId)).toMatchObject({ held_for: "unclear" });
    expect(apps.store!.seen).toBe(1);
  });

  test("after an outage, a second payment and an order typed by hand are held, the rest go out", async () => {
    const { id, apps } = await space(["store", { lookup: true, makesOrders: true }]);
    apps.store!.answer = () => 503;
    const who = someone();
    const first = order(minutesAgo(6), who);
    const second = order(minutesAgo(2), who);
    const typed = order(new Date(), { ...someone(), quantity: 7 });
    for (const s of [first, second, typed, sample("stock"), sample("stock")]) await arrive(id, s);
    await turnUntil(async () => (await statuses(id)).kept === 5);
    apps.store!.lookup = (p) => (Number(p.get("amount")) === typed.amount ? { match: "similar", order: "#777" } : { match: "none" });
    apps.store!.answer = () => 200;
    await turnUntil(async () => (await statuses(id)).recovered === 3);
    expect(await statuses(id)).toEqual({ recovered: 3, needs: 2 });
    expect(await slip(second.externalId, apps.store!.appId)).toMatchObject({ held_for: "paid_twice" });
    expect(await slip(typed.externalId, apps.store!.appId)).toMatchObject({ held_for: "typed_by_hand" });
    await turn();
    expect((await messages(id)).at(-1)).toContain("3 updates recovered. 2 need you.");
    // The history says why it was held, so that's still there after someone decides.
    const held = (await row<{ id: string }>("select id from events where external_id = $1", [second.externalId]))!;
    expect((await readEvent(id, held.id))!.story.find((m) => m.title === "Held before store")!.text).toContain("same customer");
  });

  test("the same customer paying twice on a normal day isn't held", async () => {
    const { id, apps } = await space(["store", { lookup: true, makesOrders: true }]);
    const who = someone();
    await arrive(id, order(minutesAgo(3), who));
    await arrive(id, order(new Date(), who));
    await turnUntil(() => apps.store!.got.length === 2);
  });
});

describe("when Holdfast itself was down", () => {
  /** The sender's list has these, and our door was shut when they were sent. */
  async function missWhileDown(id: string, n: number, minutes: number) {
    await setReceiver(id, false, minutesAgo(minutes));
    const lost = many(n);
    await queue(pool, id, lost);
    for (const s of lost) expect((await arrive(id, s)).status).toBe(503);
    await pool.query("update sender_events set sent_at = now(), accepted = false where workspace_id = $1", [id]);
    await setReceiver(id, true);
    return lost;
  }

  test("a short gap: what was missed is found and delivered with no clicks", async () => {
    const { id, apps } = await space("store");
    await missWhileDown(id, 12, 6);
    await turnUntil(() => apps.store!.got.length === 12);
    await turn();
    expect(await statuses(id)).toEqual({ recovered: 12 });
    expect((await messages(id)).at(-1)).toContain("12 updates recovered");
  });

  test("a long gap: found, but nothing is sent until someone says so", async () => {
    const { id, apps } = await space("store");
    await missWhileDown(id, 40, 120);
    for (let i = 0; i < 3; i++) await turn();
    expect(await statuses(id)).toEqual({ missed: 40 });
    expect(apps.store!.got).toHaveLength(0);
    // Pressed twice at the same moment, as people do.
    const got = await Promise.all([1, 2].map(() => transaction((db) => getBack(db, id))));
    expect(got[0]! + got[1]!).toBe(40);
    await turnUntil(() => apps.store!.got.length >= 40);
    await turn();
    expect(apps.store!.got).toHaveLength(40);
    expect(await statuses(id)).toEqual({ recovered: 40 });
  });

  test("the sender trying again by itself never makes a second copy", async () => {
    const { id, apps } = await space("store");
    const lost = await missWhileDown(id, 5, 120);
    await compare(id);
    await Promise.all([...lost.map((s) => arrive(id, s)), transaction((db) => getBack(db, id))]);
    await turnUntil(() => apps.store!.got.length >= 5);
    await turn();
    expect(apps.store!.got).toHaveLength(5);
  });

  test("comparing when nothing is missing changes nothing", async () => {
    const { id } = await space("store");
    const s = sample("order");
    await queue(pool, id, [s]);
    await arrive(id, s);
    await pool.query("update sender_events set sent_at = now(), accepted = true");
    await compare(id);
    expect((await row<{ n: number }>("select count(*) n from events"))!.n).toBe(1);
    expect(await messages(id)).toEqual([]);
  });
});

describe("looking days later", () => {
  /** Moves everything that happened back in time, as if nobody had opened the page since. */
  async function daysPass(id: string, days: number) {
    const back = `- interval '${days} days'`;
    await pool.query(`update events set sent_at = sent_at ${back}, received_at = received_at ${back}, missed_at = missed_at ${back} where workspace_id = $1`, [id]);
    await pool.query(`update outages set started_at = started_at ${back}, ended_at = ended_at ${back}, finished_at = finished_at ${back} where workspace_id = $1`, [id]);
  }

  test.each([[1, 7], [4, 7], [12, 30], [60, 0]])("an outage from %i days ago is still at the top, with its updates", async (ago, shows) => {
    const { id, apps } = await space("store");
    apps.store!.answer = () => 503;
    for (const s of many(8)) await arrive(id, s);
    await turnUntil(async () => (await statuses(id)).kept === 8);
    apps.store!.answer = () => 200;
    await turnUntil(async () => (await statuses(id)).recovered === 8);
    await turn();
    await daysPass(id, ago);

    const page = await readToday(await openWorkspace(id), {});
    expect(page.days).toBe(shows);
    expect(page.away).toEqual({ outages: 1, recovered: 8 });
    expect(page.counts.recovered).toBe(8);
    expect(page.outage!.tally.back).toBe(8);

    // Once someone has seen it, it moves to the list of past ones and can still be opened.
    await pool.query("update outages set seen_at = now() where workspace_id = $1", [id]);
    const after = await readToday(await openWorkspace(id), { outage: page.outage!.id });
    expect(after.outage).toBeNull();
    expect(after.past).toHaveLength(1);
    expect(after.picked!.tally.back).toBe(8);
  });

  test("something waiting for a decision never drops off, however old", async () => {
    const { id, apps } = await space("store");
    apps.store!.answer = () => 422;
    await arrive(id, sample("order"));
    for (let i = 0; i < 5; i++) await turn();
    await daysPass(id, 90);
    expect((await readToday(await openWorkspace(id), { days: 1 })).counts.needs).toBe(1);
  });
});

test("Try it out counts and lists what came from outside too", async () => {
  const { id } = await space("store", "email");
  for (const s of many(5)) await arrive(id, s);
  await turnUntil(async () => (await statuses(id)).ok === 5);
  const lab = await readLab(await openWorkspace(id));
  expect(lab).toMatchObject({ saved: 5, missed: 0, sent: 0, canRepeat: false });
  expect(lab.counts.all).toBe(5);
  expect(lab.rows).toHaveLength(5);
});

describe("the outage report, for each team", () => {
  const reports = async (id: string) => {
    const { outage } = await readToday(await openWorkspace(id), {});
    const facts = await readReport(id, outage!.id);
    return Object.fromEntries(TEAMS.map(([team]) => [team, writeReport(team, outage!, facts, new Date().toISOString())]));
  };

  test("names people only for support and operations, and counts the same everywhere", async () => {
    const { id, apps } = await space(["store", { makesOrders: true }]);
    apps.store!.answer = () => 503;
    const order = sample("order");
    for (const s of [order, sample("refund"), sample("stock"), sample("code")]) await arrive(id, s);
    await turnUntil(async () => (await statuses(id)).kept === 4);
    apps.store!.answer = () => 200;
    await turnUntil(async () => (await statuses(id)).recovered === 4);
    await turn();

    const { title, email, order_no } = (await pool.query("select title, email, order_no from events where external_id = $1", [order.externalId])).rows[0];
    const r = await reports(id);
    expect(r.support).toContain(`${title} (${email}), order ${order_no}`);
    expect(r.ops).toMatch(new RegExp(`Pack these first[^]*order ${order_no}, ${title}`));
    expect(r.ops).toContain("Stock changes that came in late");
    expect(r.marketing).toContain("Yes. 1 paid order worth");
    expect(r.tech).toContain("It answered with error 503");
    for (const team of ["everyone", "marketing", "tech"]) for (const secret of [title, email, order_no]) expect(r[team]).not.toContain(secret);
    for (const team of ["everyone", "tech"]) expect(r[team]).toContain("4 updates");
  });

  test("tells support not to promise an order that is still held", async () => {
    const { id, apps } = await space(["store", { makesOrders: true }]);
    apps.store!.answer = () => 503;
    const first = sample("order");
    await arrive(id, first);
    await turnUntil(async () => (await statuses(id)).kept === 1);
    apps.store!.answer = (() => 422) as never;
    await turnUntil(async () => (await statuses(id)).needs === 1);
    await turn();
    const r = await reports(id);
    expect(r.support).toMatch(/don’t promise anything yet:[^]*the app said no/);
    expect(r.support).not.toContain("tell them it’s fine");
    expect(r.ops).toContain("Don’t pack these yet");
    expect(r.tech).toContain(`${first.externalId}: the app said no`);
  });

  test("doesn’t send operations packing when only email was down, and one space can’t read another’s", async () => {
    const { id, apps } = await space("email");
    apps.email!.answer = () => 503;
    await arrive(id, sample("order"));
    await turnUntil(async () => (await statuses(id)).kept === 1);
    apps.email!.answer = () => 200;
    await turnUntil(async () => (await statuses(id)).recovered === 1);
    await turn();
    const r = await reports(id);
    expect(r.ops).toContain("Nothing for you to do");
    expect(r.marketing).toContain("went through as normal");
    const { outage } = await readToday(await openWorkspace(id), {});
    expect(await readReport("someone-elses-key", outage!.id)).toBeNull();
  });
});
