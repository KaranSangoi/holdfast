import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { pool, rows, transaction } from "../lib/db";

/** Runs each file in db/migrations once, in name order. */
export async function migrate() {
  await pool.query("create table if not exists migrations (name text primary key, at timestamptz default now())");
  const done = new Set((await rows<{ name: string }>("select name from migrations")).map((r) => r.name));
  const folder = path.join(import.meta.dirname, "migrations");
  for (const name of (await readdir(folder)).filter((f) => f.endsWith(".sql")).sort()) {
    if (done.has(name)) continue;
    const sql = await readFile(path.join(folder, name), "utf8");
    await transaction(async (db) => {
      await db.query(sql);
      await db.query("insert into migrations (name) values ($1)", [name]);
    });
    console.log(`applied ${name}`);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]).toLowerCase() === import.meta.filename.toLowerCase()) {
  await migrate();
  await pool.end();
}
