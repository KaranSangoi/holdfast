import { randomUUID } from "node:crypto";
import { sample } from "@/lab/samples";
import { signAs } from "@/lib/signatures";

/**
 * Sends signed updates to any running copy from outside, the way the reviewer might.
 *   npm run rush -- https://your-site/in/<key>/stripe <secret> [how many] [seconds]
 */
const [address, secret, n = "100", over = "10"] = process.argv.slice(2);
if (!address || !secret) {
  console.log("Use: npm run rush -- <Stripe address from Connections> <secret in use> [how many] [seconds]");
  process.exit(1);
}
const total = Number(n);
const gap = (Number(over) * 1000) / total;
const start = performance.now();
const times: number[] = [];
const answers: Record<string, number> = {};

await Promise.all(
  Array.from({ length: total }, async (_, i) => {
    await new Promise((r) => setTimeout(r, i * gap));
    const s = sample("order");
    const began = performance.now();
    const reply = await fetch(address, { method: "POST", body: s.raw, headers: signAs("stripe", randomUUID(), s.type, s.raw, secret) }).catch(() => undefined);
    times.push(performance.now() - began);
    const key = reply ? `${reply.status} ${await reply.text()}` : "no answer";
    answers[key] = (answers[key] ?? 0) + 1;
  }),
);
times.sort((a, b) => a - b);
const at = (p: number) => `${Math.round(times[Math.min(times.length - 1, Math.floor(times.length * p))]!)} ms`;
console.log(`${total} sent in ${((performance.now() - start) / 1000).toFixed(1)} seconds`);
console.log(answers);
console.log(`Time to say OK: half under ${at(0.5)}, 95% under ${at(0.95)}, slowest ${at(1)}`);
