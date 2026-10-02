import type { Pool } from "pg";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { type Database, schema } from "@/db";
import { createBooking, recordOfflinePayment } from "@/lib/bookings/service";
import { createEnquiry } from "@/lib/enquiries/service";
import { contact, freshDatabase, party, seedSeason, TEST_DATABASE_URL } from "@/test/db";
import { groupSources, seasonReport } from "./service";

describe("sources", () => {
  it("groups enquiries by source and campaign, counting only confirmed bookings", () => {
    const rows = groupSources(
      [
        { source: "website", attribution: { fbclid: "x", utm_campaign: "Spring" }, bookingStatus: "confirmed", bookingValuePence: 189_000 },
        { source: "website", attribution: { utm_source: "facebook", utm_campaign: "Spring" }, bookingStatus: null, bookingValuePence: null },
        { source: "website", attribution: null, bookingStatus: "provisional", bookingValuePence: 94_500 },
        { source: "phone", attribution: null, bookingStatus: "paid_in_full", bookingValuePence: 300_000 },
        { source: "returning", attribution: null, bookingStatus: null, bookingValuePence: null },
      ],
      { count: 1, valuePence: 50_000 },
    );
    expect(rows.map((r) => [r.label, r.enquiries, r.booked, r.valuePence])).toEqual([
      ["Phone", 1, 1, 300_000],
      ["Facebook ad · Spring", 2, 1, 189_000],
      ["Website (direct)", 1, 0, 0],
      ["Returning customer (rebook link)", 1, 0, 0],
      ["Booked directly (no enquiry)", 0, 1, 50_000],
    ]);
  });
});

const run = TEST_DATABASE_URL ? describe : describe.skip;

run("season report (real Postgres)", () => {
  let db: Database;
  let pool: Pool;
  let actor: { id: string; label: string };
  beforeEach(async () => {
    if (pool) await pool.end();
    ({ db, pool } = await freshDatabase());
    ({ actor } = await seedSeason(db));
  });
  afterAll(async () => pool?.end());

  it("adds up occupancy, money, overdue balances and sources", async () => {
    const T0 = new Date("2027-01-10T10:00:00Z");
    const { id: enquiryId } = await createEnquiry(
      db,
      { source: "website", firstName: "A", lastName: "B", email: "lead1@example.com", lakePreference: "draw", anglers: 4, nonAnglers: 0, arrivalDate: "2027-05-15", attribution: { fbclid: "x", utm_campaign: "Spring" } },
      actor,
    );
    const a = await createBooking(db, { arrivalDate: "2027-05-15", bookingType: "draw", contact: contact(1), party: party(4), enquiryId }, actor, T0);
    await recordOfflinePayment(db, a.id, { kind: "deposit", method: "bank_transfer", amountPence: 100_000, paidOn: "2027-01-10" }, actor, T0);
    await createBooking(db, { arrivalDate: "2027-05-22", bookingType: "bay", contact: contact(2), party: party(2) }, actor, T0); // on hold

    const r = (await seasonReport(db, 2027, new Date("2027-04-01T10:00:00Z")))!;
    expect(r.occupancy).toMatchObject({ anglersBooked: 4, openWeeks: 7, anglerCapacity: 7 * 24 });
    expect(r.money).toMatchObject({ bookedValue: 378_000, received: 100_000, outstanding: 278_000, onHoldValue: 0 });
    expect(r.money.overdue).toBe(278_000); // balance was due 20 March
    expect(r.sources[0]).toMatchObject({ label: "Facebook ad · Spring", enquiries: 1, booked: 1, valuePence: 378_000 });
    expect(r.rebooking).toBeNull();
    await db.delete(schema.activity);
  });
});
