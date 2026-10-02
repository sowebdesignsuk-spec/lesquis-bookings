/**
 * Database client.
 * - On Vercel / Neon: the Neon WebSocket driver, which supports real transactions with
 *   row locks (needed by the capacity check). DATABASE_URL is added by the Neon integration.
 * - Local development and tests: a plain Postgres on localhost via node-postgres.
 */
import { Pool as NeonPool } from "@neondatabase/serverless";
import { drizzle as drizzleNeon } from "drizzle-orm/neon-serverless";
import { drizzle as drizzlePg } from "drizzle-orm/node-postgres";
import { Pool as PgPool } from "pg";
import * as schema from "./schema";

export type Database = ReturnType<typeof drizzleNeon<typeof schema>>;

let _db: Database | undefined;

export function isLocalDatabase(url: string): boolean {
  return /@(localhost|127\.0\.0\.1)(:\d+)?\//.test(url);
}

export function db(): Database {
  if (!_db) {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error("DATABASE_URL is not set. Run `vercel env pull .env.local`.");
    _db = isLocalDatabase(url)
      ? (drizzlePg(new PgPool({ connectionString: url }), { schema }) as unknown as Database)
      : drizzleNeon(new NeonPool({ connectionString: url }), { schema });
  }
  return _db;
}

export { schema };
