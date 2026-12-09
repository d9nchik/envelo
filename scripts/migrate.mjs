import { Pool } from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  console.error("[envelo:migrate] DATABASE_URL is not set.");
  process.exit(1);
}

const MAX_ATTEMPTS = 20;
const RETRY_DELAY_MS = 1500;

async function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function main() {
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    const pool = new Pool({ connectionString });
    try {
      await pool.query("SELECT 1");
      const db = drizzle(pool);
      await migrate(db, { migrationsFolder: "./drizzle" });
      console.log("[envelo:migrate] Database migrations up to date.");
      await pool.end();
      return;
    } catch (err) {
      await pool.end().catch(() => {});
      if (attempt === MAX_ATTEMPTS) {
        console.error("[envelo:migrate] Migration failed after retries:", err);
        process.exit(1);
      }
      console.warn(
        `[envelo:migrate] Waiting for PostgreSQL (attempt ${attempt}/${MAX_ATTEMPTS})...`,
      );
      await sleep(RETRY_DELAY_MS);
    }
  }
}

main();
