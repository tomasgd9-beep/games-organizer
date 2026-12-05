import "server-only";
import path from "node:path";
import * as schema from "./schema";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";

/**
 * Production: Neon (DATABASE_URL, WebSocket pool so transactions work).
 * Local dev / tests: PGlite (embedded Postgres in ./.pglite) — no setup needed.
 */
export type DB = PgDatabase<PgQueryResultHKT, typeof schema>;

let dbPromise: Promise<DB> | null = null;

async function init(): Promise<DB> {
  const url = process.env.DATABASE_URL;
  if (url) {
    const { Pool, neonConfig } = await import("@neondatabase/serverless");
    const { drizzle } = await import("drizzle-orm/neon-serverless");
    const ws = (await import("ws")).default;
    neonConfig.webSocketConstructor = ws;
    const pool = new Pool({ connectionString: url });
    return drizzle({ client: pool, schema }) as unknown as DB;
  }
  const { PGlite } = await import("@electric-sql/pglite");
  const { drizzle } = await import("drizzle-orm/pglite");
  const { migrate } = await import("drizzle-orm/pglite/migrator");
  const dir = process.env.PGLITE_DIR ?? path.join(process.cwd(), ".pglite");
  const client = new PGlite(dir === "memory" ? undefined : dir);
  const db = drizzle({ client, schema });
  await migrate(db, { migrationsFolder: path.join(process.cwd(), "drizzle") });
  return db as unknown as DB;
}

export function getDb(): Promise<DB> {
  // Keep one instance across hot reloads in dev.
  const g = globalThis as unknown as { __goDb?: Promise<DB> };
  if (!g.__goDb) g.__goDb = dbPromise ?? (dbPromise = init());
  return g.__goDb;
}

export { schema };
