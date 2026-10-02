/**
 * Integration-test helpers: a real Postgres database, migrated from scratch.
 * Set TEST_DATABASE_URL (e.g. postgres://postgres@127.0.0.1:5433/lesquis_test).
 * CI provides one via a Postgres service container.
 */
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";
import * as schema from "@/db/schema";
import type { Database } from "@/db";

export const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL;

export async function freshDatabase(): Promise<{ db: Database; pool: Pool }> {
  const pool = new Pool({ connectionString: TEST_DATABASE_URL, max: 10 });
  await pool.query("drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;");
  const db = drizzle(pool, { schema });
  await migrate(db, { migrationsFolder: "./drizzle" });
  return { db: db as unknown as Database, pool };
}

/** A 2027 season with every Saturday in May–June open and website prices. */
export async function seedSeason(db: Database) {
  await db.insert(schema.seasons).values({ year: 2027, firstSaturday: "2027-05-01", lastSaturday: "2027-06-26" });
  const weeks = ["2027-05-01", "2027-05-08", "2027-05-15", "2027-05-22", "2027-05-29", "2027-06-05", "2027-06-12"];
  await db.insert(schema.tripWeeks).values(
    weeks.map((d) => ({ arrivalDate: d, seasonYear: 2027, packageType: d < "2027-06" ? ("full_package" as const) : ("self_drive" as const) })),
  );
  await db.insert(schema.prices).values([
    { seasonYear: 2027, packageType: "full_package", anglerPence: 94_500, elfExclusiveAnglerPence: 99_500, nonAnglerPence: 29_500, foodPackagePence: null },
    { seasonYear: 2027, packageType: "self_drive", anglerPence: 46_000, elfExclusiveAnglerPence: 49_500, nonAnglerPence: 20_000, foodPackagePence: 23_500 },
  ]);
  const [user] = await db.insert(schema.users).values({ email: "staff@example.com", role: "staff" }).returning();
  return { actor: { id: user.id, label: user.email } };
}

export const contact = (n = 1) => ({
  firstName: "Lead",
  lastName: `Angler${n}`,
  email: `lead${n}@example.com`,
  phone: "07000 000000",
});

export const party = (anglers: number, nonAnglers = 0) => ({
  anglers: Array.from({ length: anglers }, (_, i) => (i === 0 ? "Lead Angler" : null)),
  nonAnglers: Array.from({ length: nonAnglers }, () => null),
});
