// Runs database migrations on deploy (Vercel build). Skips when no database is configured (local dev uses PGlite).
// Prefers the direct (unpooled) connection for migrations when available.
import { Pool, neonConfig } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-serverless";
import { migrate } from "drizzle-orm/neon-serverless/migrator";
import ws from "ws";

const url = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
if (!url) {
  console.log("[migrate] No DATABASE_URL — skipping (local dev uses PGlite).");
  process.exit(0);
}
neonConfig.webSocketConstructor = ws;
const pool = new Pool({ connectionString: url });
await migrate(drizzle({ client: pool }), { migrationsFolder: "./drizzle" });
await pool.end();
console.log("[migrate] Database is up to date.");
