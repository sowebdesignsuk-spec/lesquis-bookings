import type { Pool } from "pg";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { type Database, schema } from "@/db";
import { createBooking } from "@/lib/bookings/service";
import { contact, freshDatabase, seedSeason, TEST_DATABASE_URL } from "@/test/db";
import { getCustomer, listCustomers, updateCustomer } from "./service";

const run = TEST_DATABASE_URL ? describe : describe.skip;

run("customers (real Postgres)", () => {
  let db: Database;
  let pool: Pool;
  let actor: { id: string; label: string };
  beforeEach(async () => {
    if (pool) await pool.end();
    ({ db, pool } = await freshDatabase());
    ({ actor } = await seedSeason(db));
  });
  afterAll(async () => pool?.end());

  const T0 = new Date("2027-01-10T10:00:00Z");
  const today = "2027-01-10";

  it("finds customers by name, email, phone, booking reference or a party member, with their trips", async () => {
    const a = await createBooking(db, { arrivalDate: "2027-05-15", bookingType: "draw", contact: contact(1), party: { anglers: ["Lead Angler1", "Bobby Bream"], nonAnglers: [] } }, actor, T0);
    await createBooking(db, { arrivalDate: "2027-06-05", bookingType: "bay", contact: contact(1), party: { anglers: ["Lead Angler1"], nonAnglers: [] } }, actor, T0);
    await createBooking(db, { arrivalDate: "2027-05-22", bookingType: "draw", contact: contact(2), party: { anglers: ["Other"], nonAnglers: [] } }, actor, T0);
    await db.update(schema.bookings).set({ status: "confirmed" });
    const [ref] = await db.select({ reference: schema.bookings.reference }).from(schema.bookings).where((await import("drizzle-orm")).eq(schema.bookings.id, a.id));

    expect(await listCustomers(db, { today })).toHaveLength(2);
    for (const q of ["angler1", "lead1@example", ref.reference.toLowerCase(), "bobby"]) {
      const r = await listCustomers(db, { q, today });
      expect(r.map((x) => x.customer.email)).toEqual(["lead1@example.com"]);
    }
    const [one] = await listCustomers(db, { q: "lead1", today });
    expect(one).toMatchObject({ trips: 2, nextArrival: "2027-05-15", valuePence: 189_000 + 46_000 });
    expect((await listCustomers(db, { today, filter: "returning" })).map((r) => r.customer.email)).toEqual(["lead1@example.com"]);

    const profile = (await getCustomer(db, one.customer.id, T0))!;
    expect(profile.bookings).toHaveLength(2);
    expect(profile.bookings.find((r) => r.booking.id === a.id)).toMatchObject({ anglers: 2, nonAnglers: 0, paid: 0 });
    expect(profile.totals).toMatchObject({ trips: 2, valuePence: 235_000, outstandingPence: 235_000 });
  });

  it("edits contact details but never lets two customers share an email", async () => {
    await createBooking(db, { arrivalDate: "2027-05-15", bookingType: "draw", contact: contact(1), party: { anglers: [null], nonAnglers: [] } }, actor, T0);
    await createBooking(db, { arrivalDate: "2027-05-15", bookingType: "draw", contact: contact(2), party: { anglers: [null], nonAnglers: [] } }, actor, T0);
    const [c1, c2] = (await listCustomers(db, { today })).map((r) => r.customer).sort((x, y) => x.email.localeCompare(y.email));
    await expect(updateCustomer(db, c2.id, { ...c2, email: "LEAD1@example.com" }, actor)).rejects.toThrow(/Another customer/);
    const r = await updateCustomer(db, c1.id, { ...c1, phone: "07700 111222", notes: "Prefers Long Lake" }, actor);
    expect(r.changed.sort()).toEqual(["notes", "phone"]);
  });
});
