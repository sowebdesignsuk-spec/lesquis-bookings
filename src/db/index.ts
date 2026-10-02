/**
 * Database client.
 * Uses the Neon WebSocket driver so we get real transactions with row locks
 * (needed by the capacity check). DATABASE_URL is added automatically by the
 * Neon integration in Vercel; locally it comes from `.env.local` (`vercel env pull`).
 */
import { Pool } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-serverless";
import * as schema from "./schema";

let _db: ReturnType<typeof drizzle<typeof schema>> | undefined;

export function db() {
  if (!_db) {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error("DATABASE_URL is not set. Run `vercel env pull .env.local`.");
    _db = drizzle(new Pool({ connectionString: url }), { schema });
  }
  return _db;
}

export { schema };
