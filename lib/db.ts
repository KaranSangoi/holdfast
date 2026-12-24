import pg from "pg";

// Counts come back as bigint, which pg hands over as text. Ours always fit in a number.
pg.types.setTypeParser(20, Number);

const globalForPool = globalThis as unknown as { pool?: pg.Pool };

export const pool =
  globalForPool.pool ??
  new pg.Pool({
    connectionString: process.env.DATABASE_URL,
    max: Number(process.env.DATABASE_POOL ?? 10),
    connectionTimeoutMillis: 5_000,
    idleTimeoutMillis: 10_000,
  });
// An idle connection dropping (a database restart, say) must not take the process down.
if (!globalForPool.pool) pool.on("error", (error) => console.error("database connection lost:", error.message));
globalForPool.pool = pool;

export type Db = Pick<pg.PoolClient, "query">;

export async function rows<T>(sql: string, params: unknown[] = [], db: Db = pool): Promise<T[]> {
  return (await db.query(sql, params)).rows as T[];
}

export async function row<T>(sql: string, params: unknown[] = [], db: Db = pool): Promise<T | undefined> {
  return (await rows<T>(sql, params, db))[0];
}

export async function transaction<T>(work: (db: Db) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query("begin");
    const result = await work(client);
    await client.query("commit");
    return result;
  } catch (error) {
    await client.query("rollback").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}
