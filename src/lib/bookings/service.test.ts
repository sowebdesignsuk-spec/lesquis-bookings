import { eq } from "drizzle-orm";
import type { Pool } from "pg";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { type Database, schema } from "@/db";
import { contact, freshDatabase, party, seedSeason, TEST_DATABASE_URL } from "@/test/db";
import {
  type Actor,
  BookingError,
  cancelBooking,
  createBooking,
  extendHold,
  paymentTotals,
  recordOfflinePayment,
  updateBooking,
  weekAllocations,
} from "./service";

const WEEK = "2027-05-15";
const run = TEST_DATABASE_URL ? describe : describe.skip;

run("booking service (real Postgres)", () => {
  let db: Database;
  let pool: Pool;
  let actor: Actor;

  beforeEach(async () => {
    if (pool) await pool.end();
    ({ db, pool } = await freshDatabase());
    ({ actor } = await seedSeason(db));
  });
  afterAll(async () => pool?.end());

  const get = async (id: string) => (await db.select().from(schema.bookings).where(eq(schema.bookings.id, id)))[0];

  it("creates a provisional booking with a 48h hold, quote, deposit and party", async () => {
    const now = new Date("2027-01-10T10:00:00Z");
    const { id, reference } = await createBooking(
      db,
      { arrivalDate: WEEK, bookingType: "draw", contact: contact(), party: party(5, 1) },
      actor,
      now,
    );
    const b = await get(id);
    expect(reference).toMatch(/^LQ27-[A-Z2-9]{4}$/);
    expect(b.status).toBe("provisional");
    expect(b.holdExpiresAt?.toISOString()).toBe("2027-01-12T10:00:00.000Z");
    expect(b.quotedTotalPence).toBe(5 * 94_500 + 29_500);
    expect(b.depositDuePence).toBe(5 * 25_000);
    expect(b.balanceDueOn).toBe("2027-03-20"); // 8 weeks before 15 May
    const pax = await db.select().from(schema.passengers).where(eq(schema.passengers.bookingId, id));
    expect(pax.filter((p) => p.role === "angler")).toHaveLength(5);
    expect(pax.filter((p) => p.isLead)).toHaveLength(1);
    expect(await weekAllocations(db, WEEK, now)).toEqual([{ id, type: "draw", anglers: 5 }]);
  });

  it("charges a total typed in by staff, keeping the difference from the price list on record", async () => {
    const now = new Date("2027-01-10T10:00:00Z");
    const { id } = await createBooking(
      db,
      { arrivalDate: WEEK, bookingType: "draw", contact: contact(), party: party(2), agreedTotalPence: 175_000 },
      actor,
      now,
    );
    const b = await get(id);
    expect(b).toMatchObject({ quotedTotalPence: 175_000, adjustmentPence: 175_000 - 189_000, adjustmentReason: "Price agreed with the customer" });
    expect(b.depositDuePence).toBe(50_000);
    // Same as the price list: no adjustment recorded. A tiny total caps the deposit.
    const same = await get((await createBooking(db, { arrivalDate: WEEK, bookingType: "draw", contact: contact(2), party: party(2), agreedTotalPence: 189_000 }, actor, now)).id);
    expect(same).toMatchObject({ adjustmentPence: 0, adjustmentReason: null });
    const tiny = await get((await createBooking(db, { arrivalDate: WEEK, bookingType: "draw", contact: contact(3), party: party(2), agreedTotalPence: 30_000 }, actor, now)).id);
    expect(tiny.depositDuePence).toBe(30_000);
  });

  it("refuses a group that doesn't fit and leaves nothing behind", async () => {
    await createBooking(db, { arrivalDate: WEEK, bookingType: "draw", contact: contact(1), party: party(15) }, actor);
    await expect(
      createBooking(db, { arrivalDate: WEEK, bookingType: "draw", contact: contact(2), party: party(4) }, actor),
    ).rejects.toThrow(/doesn't fit/);
    expect(await db.select().from(schema.bookings)).toHaveLength(1);
    expect(await db.select().from(schema.customers)).toHaveLength(1);
  });

  it("never overbooks when two staff book the last places at the same moment", async () => {
    await createBooking(db, { arrivalDate: WEEK, bookingType: "draw", contact: contact(1), party: party(14) }, actor);
    const attempts = await Promise.allSettled(
      [2, 3, 4, 5].map((n) =>
        createBooking(db, { arrivalDate: WEEK, bookingType: "draw", contact: contact(n), party: party(4) }, actor),
      ),
    );
    expect(attempts.filter((a) => a.status === "fulfilled")).toHaveLength(1);
    const total = (await weekAllocations(db, WEEK)).reduce((s, a) => s + a.anglers, 0);
    expect(total).toBe(18);
  });

  it("applies the Elf exclusive rule: Old/Long capped at 13", async () => {
    await createBooking(db, { arrivalDate: WEEK, bookingType: "elf_exclusive", contact: contact(1), party: party(3) }, actor);
    await createBooking(db, { arrivalDate: WEEK, bookingType: "draw", contact: contact(2), party: party(13) }, actor);
    await expect(
      createBooking(db, { arrivalDate: WEEK, bookingType: "draw", contact: contact(3), party: party(1) }, actor),
    ).rejects.toThrow(/Old and Long/);
  });

  it("an expired hold frees its places, and reinstating re-checks availability", async () => {
    const t0 = new Date("2027-01-10T10:00:00Z");
    const later = new Date("2027-01-13T10:00:00Z"); // 72h later
    const first = await createBooking(db, { arrivalDate: WEEK, bookingType: "bay", contact: contact(1), party: party(6) }, actor, t0);
    // The hold has lapsed, so Bay is free again for someone else.
    await createBooking(db, { arrivalDate: WEEK, bookingType: "bay", contact: contact(2), party: party(6) }, actor, later);
    await expect(extendHold(db, first.id, 48, actor, later)).rejects.toThrow(/places have gone/);
  });

  it("extending a live hold adds time to the current deadline", async () => {
    const t0 = new Date("2027-01-10T10:00:00Z");
    const { id } = await createBooking(db, { arrivalDate: WEEK, bookingType: "draw", contact: contact(), party: party(2) }, actor, t0);
    const expiry = await extendHold(db, id, 24, actor, new Date("2027-01-11T10:00:00Z"));
    expect(expiry.toISOString()).toBe("2027-01-13T10:00:00.000Z");
  });

  it("recording the deposit confirms the booking; the balance marks it paid in full", async () => {
    const { id } = await createBooking(db, { arrivalDate: WEEK, bookingType: "draw", contact: contact(), party: party(2) }, actor);
    const r1 = await recordOfflinePayment(db, id, { kind: "deposit", method: "bank_transfer", amountPence: 50_000, paidOn: "2027-01-11" }, actor);
    expect(r1.status).toBe("confirmed");
    expect((await get(id)).holdExpiresAt).toBeNull();
    const r2 = await recordOfflinePayment(db, id, { kind: "balance", method: "bank_transfer", amountPence: 2 * 94_500 - 50_000, paidOn: "2027-03-01" }, actor);
    expect(r2.status).toBe("paid_in_full");
    expect((await paymentTotals(db, id)).paidPence).toBe(189_000);
  });

  it("a late deposit after the places have gone is kept but flagged for review", async () => {
    const t0 = new Date("2027-01-10T10:00:00Z");
    const later = new Date("2027-01-14T10:00:00Z");
    const first = await createBooking(db, { arrivalDate: WEEK, bookingType: "bay_exclusive", contact: contact(1), party: party(6) }, actor, t0);
    await createBooking(db, { arrivalDate: WEEK, bookingType: "bay", contact: contact(2), party: party(1) }, actor, later);
    const r = await recordOfflinePayment(db, first.id, { kind: "deposit", method: "bank_transfer", amountPence: 150_000, paidOn: "2027-01-14" }, actor, later);
    expect(r.needsReview).toBe(true);
    const [p] = await db.select().from(schema.payments).where(eq(schema.payments.bookingId, first.id));
    expect(p.needsReview).toBe(true);
    expect((await get(first.id)).status).toBe("provisional"); // displayed as expired
  });

  it("editing re-checks capacity and re-prices; moving weeks frees the old week", async () => {
    const { id } = await createBooking(db, { arrivalDate: WEEK, bookingType: "draw", contact: contact(1), party: party(4) }, actor);
    await createBooking(db, { arrivalDate: WEEK, bookingType: "draw", contact: contact(2), party: party(12) }, actor);
    await expect(updateBooking(db, id, { arrivalDate: WEEK, bookingType: "draw", party: party(7) }, actor)).rejects.toThrow(BookingError);
    await updateBooking(db, id, { arrivalDate: "2027-06-05", bookingType: "draw", party: party(7) }, actor);
    const b = await get(id);
    expect(b.arrivalDate).toBe("2027-06-05");
    expect(b.packageType).toBe("self_drive");
    expect(b.quotedTotalPence).toBe(7 * 46_000);
    expect((await weekAllocations(db, WEEK)).reduce((s, a) => s + a.anglers, 0)).toBe(12);
  });

  it("cancelling releases places and blocks further changes", async () => {
    const { id } = await createBooking(db, { arrivalDate: WEEK, bookingType: "bay", contact: contact(), party: party(6) }, actor);
    await cancelBooking(db, id, "Customer changed plans", actor);
    expect(await weekAllocations(db, WEEK)).toEqual([]);
    await expect(updateBooking(db, id, { arrivalDate: WEEK, bookingType: "bay", party: party(2) }, actor)).rejects.toThrow(/cancelled/);
  });

  it("an enquiry can only be converted once", async () => {
    const [enq] = await db
      .insert(schema.enquiries)
      .values({ firstName: "A", lastName: "B", email: "ab@example.com", anglers: 2, arrivalDate: WEEK })
      .returning();
    await createBooking(db, { arrivalDate: WEEK, bookingType: "draw", contact: contact(), party: party(2), enquiryId: enq.id }, actor);
    const [after] = await db.select().from(schema.enquiries).where(eq(schema.enquiries.id, enq.id));
    expect(after.status).toBe("converted");
    await expect(
      createBooking(db, { arrivalDate: WEEK, bookingType: "draw", contact: contact(), party: party(2), enquiryId: enq.id }, actor),
    ).rejects.toThrow(/already been converted/);
  });

  it("closed weeks can't be booked", async () => {
    await db.update(schema.tripWeeks).set({ open: false }).where(eq(schema.tripWeeks.arrivalDate, WEEK));
    await expect(
      createBooking(db, { arrivalDate: WEEK, bookingType: "draw", contact: contact(), party: party(2) }, actor),
    ).rejects.toThrow(/closed/);
  });

  it("records an activity trail for everything", async () => {
    const { id } = await createBooking(db, { arrivalDate: WEEK, bookingType: "draw", contact: contact(), party: party(2) }, actor);
    await recordOfflinePayment(db, id, { kind: "deposit", method: "cash", amountPence: 50_000, paidOn: "2027-01-11" }, actor);
    await cancelBooking(db, id, "Test", actor);
    const acts = await db.select().from(schema.activity).where(eq(schema.activity.bookingId, id));
    expect(acts.map((a) => a.action).sort()).toEqual(
      ["booking.cancelled", "booking.created", "booking.status_changed", "payment.recorded"].sort(),
    );
    expect(acts.every((a) => a.actorLabel === "staff@example.com")).toBe(true);
  });
});
