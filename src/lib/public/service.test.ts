import { eq } from "drizzle-orm";
import type { Pool } from "pg";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { type Database, schema } from "@/db";
import { createBooking } from "@/lib/bookings/service";
import { contact, freshDatabase, party, seedSeason, TEST_DATABASE_URL } from "@/test/db";
import { getPublicCalendar, submitWebsiteEnquiry } from "./service";

const run = TEST_DATABASE_URL ? describe : describe.skip;
const NOW = new Date("2027-01-10T10:00:00Z");

run("website widget (real Postgres)", () => {
  let db: Database;
  let pool: Pool;
  let actor: { id: string; label: string };

  beforeEach(async () => {
    if (pool) await pool.end();
    ({ db, pool } = await freshDatabase());
    ({ actor } = await seedSeason(db));
    await db.update(schema.seasons).set({ publicBookingOpen: true });
  });
  afterAll(async () => pool?.end());

  const enquiry = (over: Partial<Parameters<typeof submitWebsiteEnquiry>[1]> = {}) => ({
    arrivalDate: "2027-05-15",
    anglers: 4,
    nonAnglers: 0,
    lake: "draw" as const,
    firstName: "Web",
    lastName: "Visitor",
    email: "web@example.com",
    phone: "07700 900456",
    message: "Hello",
    idempotencyKey: `key-${Math.random().toString(36).slice(2)}-abcdefgh`,
    ...over,
  });

  it("shows nothing until the season is opened for the website", async () => {
    await db.update(schema.seasons).set({ publicBookingOpen: false });
    expect((await getPublicCalendar(db, { anglers: 2, nonAnglers: 0, lake: "draw" }, NOW)).weeks).toEqual([]);
  });

  it("reflects real bookings as bookable / not available", async () => {
    await createBooking(db, { arrivalDate: "2027-05-15", bookingType: "draw", contact: contact(), party: party(16) }, actor, NOW);
    const cal = await getPublicCalendar(db, { anglers: 3, nonAnglers: 0, lake: "draw" }, NOW);
    expect(cal.weeks.find((w) => w.date === "2027-05-15")?.bookable).toBe(false);
    expect(cal.weeks.find((w) => w.date === "2027-05-22")?.bookable).toBe(true);
  });

  it("saves a website enquiry, records what was shown, and never reserves places", async () => {
    const r = await submitWebsiteEnquiry(db, enquiry({ attribution: { fbclid: "abc", utm_campaign: "spring" } }), NOW);
    expect(r).toMatchObject({ ok: true, waitlist: false, created: true });
    const [e] = await db.select().from(schema.enquiries);
    expect(e.attribution).toEqual({ fbclid: "abc", utm_campaign: "spring" });
    expect(e).toMatchObject({ source: "website", status: "new", shownBookable: true, anglers: 4, packageType: "full_package" });
    expect(await db.select().from(schema.bookings)).toEqual([]);
  });

  it("an enquiry for a full week goes on the waitlist (decided by the server, not the browser)", async () => {
    await createBooking(db, { arrivalDate: "2027-05-15", bookingType: "draw", contact: contact(), party: party(18) }, actor, NOW);
    const r = await submitWebsiteEnquiry(db, enquiry(), NOW);
    expect(r).toMatchObject({ ok: true, waitlist: true });
    const [e] = await db.select().from(schema.enquiries);
    expect(e).toMatchObject({ status: "waitlist", waitlistRequested: true, shownBookable: false });
  });

  it("a retried submission doesn't create a duplicate", async () => {
    const input = enquiry();
    await submitWebsiteEnquiry(db, input, NOW);
    await submitWebsiteEnquiry(db, input, NOW);
    expect(await db.select().from(schema.enquiries)).toHaveLength(1);
  });

  it("limits enquiries per email address per hour", async () => {
    // Uses the real clock: the database timestamps enquiries with the actual time.
    for (let i = 0; i < 3; i++) expect((await submitWebsiteEnquiry(db, enquiry())).ok).toBe(true);
    const r = await submitWebsiteEnquiry(db, enquiry());
    expect(r.ok).toBe(false);
  });

  it("rejects weeks that aren't open for enquiries and impossible parties", async () => {
    await db.update(schema.tripWeeks).set({ open: false }).where(eq(schema.tripWeeks.arrivalDate, "2027-05-22"));
    expect((await submitWebsiteEnquiry(db, enquiry({ arrivalDate: "2027-05-22" }), NOW)).ok).toBe(true); // closed → waitlist
    expect(await submitWebsiteEnquiry(db, enquiry({ arrivalDate: "2027-05-16", email: "x@example.com" }), NOW)).toMatchObject({ ok: false });
    expect(await submitWebsiteEnquiry(db, enquiry({ lake: "bay_exclusive", email: "y@example.com" }), NOW)).toMatchObject({ ok: false });
  });
});
