import { type ChildProcess, spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { readdir, rm, stat } from "node:fs/promises";
import net from "node:net";
import path from "node:path";
import EmbeddedPostgres from "embedded-postgres";
import pg from "pg";

/**
 * Runs everything on one computer with one command: a small Postgres of its own, the website and the worker.
 *   npm run local           start it
 *   npm run local -- fresh  start it with an empty database
 */
const root = path.join(import.meta.dirname, "..");
const folder = path.join(root, ".local-db");
const DB_PORT = 5455;

const isFree = (port: number) =>
  new Promise<boolean>((done) => {
    const probe = net.createServer();
    probe.once("error", () => done(false));
    probe.listen(port, () => probe.close(() => done(true)));
  });

async function freePort(from: number) {
  for (let port = from; port < from + 50; port++) if (await isFree(port)) return port;
  throw new Error(`No free port from ${from} to ${from + 50}.`);
}

const answers = async (url: string) => {
  const client = new pg.Client({ connectionString: url, connectionTimeoutMillis: 2_000 });
  client.on("error", () => {});
  return client.connect().then(() => client.end().then(() => true), () => false);
};

let children: ChildProcess[] = [];
let swapping = false; // true while new code replaces the running website and worker
let postgres: EmbeddedPostgres | undefined;
let stopping = false;

async function stopChildren() {
  for (const child of children) child.kill("SIGTERM");
  await Promise.race([Promise.all(children.map((c) => c.exitCode !== null || c.signalCode !== null || new Promise((done) => c.once("exit", done)))), new Promise((done) => setTimeout(done, 8_000))]);
  children = [];
}

/** The time of the newest change in our own code. */
async function newestChange() {
  const folders = ["app", "components", "db", "engine", "lab", "lib", "worker"];
  const names = (await Promise.all(folders.map(async (f) => (await readdir(path.join(root, f), { recursive: true })).map((n) => path.join(root, f, n))))).flat();
  const times = await Promise.all([...names, path.join(root, "proxy.ts")].map((n) => stat(n).then((s) => (s.isFile() ? s.mtimeMs : 0), () => 0)));
  return Math.max(...times);
}

async function stop(code: number) {
  if (stopping) return;
  stopping = true;
  console.log("\nStopping…");
  await stopChildren();
  await postgres?.stop().catch(() => {});
  process.exit(code);
}
process.on("SIGINT", () => void stop(0));
process.on("SIGTERM", () => void stop(0));

/** Runs one of our own programs with the same Node that runs this file, so it works the same on Windows. */
function run(name: string, args: string[], env: NodeJS.ProcessEnv) {
  const child = spawn(process.execPath, args, { cwd: root, env, stdio: "inherit" });
  children.push(child);
  child.once("exit", (code) => {
    if (stopping || swapping) return;
    console.error(`The ${name} stopped by itself (${code}).`);
    void stop(1);
  });
  return child;
}

const finished = (args: string[], env: NodeJS.ProcessEnv) =>
  new Promise<void>((done, fail) => {
    spawn(process.execPath, args, { cwd: root, env, stdio: ["ignore", "ignore", "inherit"] }).once("exit", (code) => (code === 0 ? done() : fail(new Error("That step didn’t finish. The reason is above."))));
  });

async function startDatabase() {
  const url = (name: string) => `postgres://postgres:local@127.0.0.1:${DB_PORT}/${name}`;
  // A window closed in a hurry can leave the database running. Then we just use it.
  if (await answers(url("postgres"))) return url("holdfast");
  if (!(await isFree(DB_PORT))) throw new Error(`Something else is using port ${DB_PORT}. Close it and try again.`);

  const problems: string[] = [];
  postgres = new EmbeddedPostgres({
    databaseDir: folder,
    port: DB_PORT,
    user: "postgres",
    password: "local",
    persistent: true,
    // Without this Windows picks an older alphabet, and ₹ or हिन्दी can't be saved.
    initdbFlags: ["--encoding=UTF8", "--locale=C"],
    postgresFlags: ["-c", "listen_addresses=127.0.0.1"],
    onLog: () => {},
    onError: (e) => void problems.push(String(e)),
  });
  try {
    if (!existsSync(path.join(folder, "PG_VERSION"))) await postgres.initialise();
    await postgres.start();
  } catch (error) {
    throw new Error(`The database didn’t start. ${error instanceof Error ? error.message : (error ?? "")}\n${problems.slice(-5).join("\n")}`);
  }
  const client = new pg.Client({ connectionString: url("postgres") });
  await client.connect();
  if (!(await client.query("select 1 from pg_database where datname = 'holdfast'")).rowCount) await client.query("create database holdfast");
  await client.end();
  return url("holdfast");
}

try {
  if (process.argv.includes("fresh")) await rm(folder, { recursive: true, force: true });
  console.log("1 of 3  Starting the database");
  const DATABASE_URL = await startDatabase();
  const port = await freePort(3000);
  const APP_URL = `http://localhost:${port}`;
  const env = { ...process.env, DATABASE_URL, APP_URL, NEXT_TELEMETRY_DISABLED: "1" };
  const next = path.join("node_modules", "next", "dist", "bin", "next");

  async function start() {
    await finished(["--import", "tsx", "db/migrate.ts"], env);
    await finished([next, "build"], env);
    // The old ones keep running until the new build is known to be good.
    swapping = true;
    await stopChildren();
    swapping = false;
    run("website", [next, "start", "-H", "localhost", "-p", String(port)], env);
    for (let i = 0; i < 60 && !stopping; i++) {
      if ((await fetch(`${APP_URL}/api/health`).catch(() => undefined))?.ok) break;
      await new Promise((done) => setTimeout(done, 500));
    }
    run("worker", ["--import", "tsx", "worker/index.ts"], env);
  }

  console.log("2 of 3  Building the website (about a minute)");
  let running = await newestChange();
  await start();
  console.log("\n3 of 3  Started the website and the worker");
  // The address is ours, so it's safe to hand to the Windows shell.
  if (process.argv.includes("open") && process.platform === "win32") spawn("cmd", ["/c", "start", "", APP_URL], { stdio: "ignore" });
  console.log(`\nReady. Open ${APP_URL} in your browser.\nTo stop, press Ctrl+C here. New code is picked up by itself.\n`);

  while (!stopping) {
    await new Promise((done) => setTimeout(done, 3_000));
    const newest = await newestChange();
    if (newest <= running || Date.now() - newest < 3_000) continue; // nothing new, or files are still being written
    running = newest;
    console.log("\nNew code. Building it now…");
    await start().then(
      () => console.log("\nNow running the new version.\n"),
      () => console.error("\nThe new code doesn’t build, so the old version may misbehave until it’s fixed.\n"),
    );
  }
} catch (error) {
  console.error(`\n${error instanceof Error ? error.message : error}`);
  await stop(1);
}
