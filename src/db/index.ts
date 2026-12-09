import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./schema";

const connectionString =
  process.env.DATABASE_URL ??
  "postgresql://envelo:envelo_dev_password@localhost:5432/envelo";

declare global {
  var __enveloPgPool: Pool | undefined;
}

const pool =
  globalThis.__enveloPgPool ??
  new Pool({
    connectionString,
    max: 10,
  });

if (process.env.NODE_ENV !== "production") {
  globalThis.__enveloPgPool = pool;
}

export const db = drizzle(pool, { schema });
export type Database = typeof db;
export { pool };
