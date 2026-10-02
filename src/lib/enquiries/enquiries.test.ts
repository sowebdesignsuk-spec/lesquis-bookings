import { eq } from "drizzle-orm";
import type { Pool } from "pg";
import { afterAll, beforeEach, expect, it, describe } from "vitest";
import { type Database, schema } from "@/db";
import { freshDatabase, seedSeason, TEST_DATABASE_URL } from "@/test/db";
import { createEnquiry, enquiryParty, saveEnquiryParty, updateEnquiry } from "./service";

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

  it("saves names taken down on an enquiry; counts follow the list and Edit details keeps them in step", async () => {
    const { id } = await createEnquiry(db, { ...base, source: "phone", arrivalDate: "2027-05-15" }, actor);
    const r = await saveEnquiryParty(db, id, { anglers: ["Sam Carp", " Jo Tench ", ""], nonAnglers: ["Pat"] }, actor);
    expect(r).toMatchObject({ anglers: 3, nonAnglers: 1, countsChanged: true });
    let [e] = await db.select().from(schema.enquiries).where(eq(schema.enquiries.id, id));
    expect(e).toMatchObject({ anglers: 3, nonAnglers: 1, partyNames: { anglers: ["Sam Carp", "Jo Tench", null], nonAnglers: ["Pat"] } });
    expect(enquiryParty(e).anglers).toEqual(["Sam Carp", "Jo Tench", null]);

    await updateEnquiry(db, id, { ...base, anglers: 2, nonAnglers: 2, arrivalDate: "2027-05-15" }, actor);
    [e] = await db.select().from(schema.enquiries).where(eq(schema.enquiries.id, id));
    expect(e.partyNames).toEqual({ anglers: ["Sam Carp", "Jo Tench"], nonAnglers: ["Pat", null] });
    await expect(saveEnquiryParty(db, id, { anglers: [], nonAnglers: [] }, actor)).rejects.toThrow(/At least one/);
  });
});
