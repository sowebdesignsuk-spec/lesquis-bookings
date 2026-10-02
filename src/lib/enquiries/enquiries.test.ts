import { eq } from "drizzle-orm";
import type { Pool } from "pg";
import { afterAll, beforeEach, expect, it, describe } from "vitest";
import { type Database, schema } from "@/db";
import { freshDatabase, seedSeason, TEST_DATABASE_URL } from "@/test/db";
import { createEnquiry, updateEnquiry } from "./service";

const run = TEST_DATABASE_URL ? describe : describe.skip;

run("editing an enquiry (real Postgres)", () => {
  let db: Database;
  let pool: Pool;
  let actor: { id: string; label: string };
  beforeEach(async () => {
    if (pool) await pool.end();
    ({ db, pool } = await freshDatabase());
    ({ actor } = await seedSeason(db));
  });
  afterAll(async () => pool?.end());

  const base = { firstName: "Sam", lastName: "Carp", email: "sam@example.com", lakePreference: "draw" as const, anglers: 2, nonAnglers: 0 };

  it("saves party size, week and contact changes and logs what changed", async () => {
    const { id } = await createEnquiry(db, { ...base, source: "phone", arrivalDate: "2027-05-15" }, actor);
    const r = await updateEnquiry(db, id, { ...base, anglers: 4, nonAnglers: 1, arrivalDate: "2027-06-12", email: "NEW@example.com" }, actor);
    expect(r.changed).toBe(4);
    const [e] = await db.select().from(schema.enquiries).where(eq(schema.enquiries.id, id));
    expect(e).toMatchObject({ anglers: 4, nonAnglers: 1, arrivalDate: "2027-06-12", packageType: "self_drive", email: "new@example.com" });
    const [log] = await db.select().from(schema.activity).where(eq(schema.activity.action, "enquiry.updated"));
    expect(log.details).toMatchObject({ changes: { anglers: { from: 2, to: 4 } } });
    expect((await updateEnquiry(db, id, { ...base, anglers: 4, nonAnglers: 1, arrivalDate: "2027-06-12", email: "new@example.com" }, actor)).changed).toBe(0);
  });

  it("won't edit an enquiry that has become a booking", async () => {
    const { id } = await createEnquiry(db, { ...base, source: "phone" }, actor);
    await db.update(schema.enquiries).set({ status: "converted" }).where(eq(schema.enquiries.id, id));
    await expect(updateEnquiry(db, id, base, actor)).rejects.toThrow(/booking/);
  });
});
