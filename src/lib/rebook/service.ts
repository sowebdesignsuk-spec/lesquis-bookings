/**
 * "Same week next year?" rebooking for returning customers.
 *
 * After a trip the customer gets a link (no sign-in needed). It shows the same Saturday
 * next year and whether it's bookable for their party (yes/no only, like the widget), and
 * one click asks us to rebook. That creates a "returning" enquiry linked to the old
 * booking, which staff handle like any other enquiry. Nothing is reserved automatically.
 */
import { and, eq, sql } from "drizzle-orm";
import { type Database, schema } from "@/db";
import { generateToken, hashToken } from "@/lib/auth/tokens";
import { createEnquiry } from "@/lib/enquiries/service";
import { getPublicCalendar } from "@/lib/public/service";

export class RebookError extends Error {}

/** Same Saturday next year: 52 weeks on, so it's always a Saturday. */
export function sameWeekNextYear(arrivalIso: string): string {
  const d = new Date(`${arrivalIso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 364);
  return d.toISOString().slice(0, 10);
}

/** Create (or refresh) the rebooking link for a booking. Returns the raw token for the email. */
export async function createRebookOffer(db: Database, bookingId: string) {
  const [b] = await db.select().from(schema.bookings).where(eq(schema.bookings.id, bookingId));
  if (!b) throw new RebookError("Booking not found.");
  const token = generateToken();
  const arrivalDate = sameWeekNextYear(b.arrivalDate);
  const [existing] = await db.select().from(schema.rebookOffers).where(eq(schema.rebookOffers.bookingId, bookingId));
  if (existing?.usedAt) return { token: null, arrivalDate: existing.arrivalDate, alreadyUsed: true };
  if (existing) {
    await db.update(schema.rebookOffers).set({ tokenHash: hashToken(token) }).where(eq(schema.rebookOffers.id, existing.id));
  } else {
    await db.insert(schema.rebookOffers).values({ bookingId, tokenHash: hashToken(token), arrivalDate });
  }
  return { token, arrivalDate, alreadyUsed: false };
}

async function partyOf(db: Database, bookingId: string) {
  const [row] = await db
    .select({
      anglers: sql<number>`count(*) filter (where ${schema.passengers.role} = 'angler')::int`,
      nonAnglers: sql<number>`count(*) filter (where ${schema.passengers.role} = 'non_angler')::int`,
    })
    .from(schema.passengers)
    .where(eq(schema.passengers.bookingId, bookingId));
  return { anglers: Math.max(1, row?.anglers ?? 1), nonAnglers: row?.nonAnglers ?? 0 };
}

export async function loadRebookOffer(db: Database, token: string, now: Date = new Date()) {
  const [row] = await db
    .select({ offer: schema.rebookOffers, booking: schema.bookings, customer: schema.customers })
    .from(schema.rebookOffers)
    .innerJoin(schema.bookings, eq(schema.rebookOffers.bookingId, schema.bookings.id))
    .innerJoin(schema.customers, eq(schema.bookings.customerId, schema.customers.id))
    .where(eq(schema.rebookOffers.tokenHash, hashToken(token)));
  if (!row) return null;
  const { offer, booking, customer } = row;
  const party = await partyOf(db, booking.id);
  // Bookable? Yes/no only, using the same rules as the website widget.
  const calendar = await getPublicCalendar(db, { ...party, lake: booking.bookingType }, now);
  const week = calendar.weeks.find((w) => w.date === offer.arrivalDate) ?? null;
  const estimate = week ? calendar.estimates[`${offer.arrivalDate.slice(0, 4)}:${week.packageType}`] ?? null : null;
  return {
    firstName: customer.firstName,
    reference: booking.reference,
    lastArrival: booking.arrivalDate,
    arrivalDate: offer.arrivalDate,
    bookingType: booking.bookingType,
    party,
    /** null = next year's dates aren't open on the website yet. */
    bookable: week ? week.bookable : null,
    packageType: week?.packageType ?? null,
    estimatePence: estimate?.totalPence ?? null,
    used: !!offer.usedAt,
  };
}

/** One click: ask to rebook. Creates a returning-customer enquiry. Safe to press twice. */
export async function requestRebook(
  db: Database,
  token: string,
  input: { anglers: number; nonAnglers: number; message?: string | null },
  now: Date = new Date(),
) {
  const data = await loadRebookOffer(db, token, now);
  if (!data) throw new RebookError("This link isn't valid.");
  const [row] = await db
    .select({ offer: schema.rebookOffers, booking: schema.bookings, customer: schema.customers })
    .from(schema.rebookOffers)
    .innerJoin(schema.bookings, eq(schema.rebookOffers.bookingId, schema.bookings.id))
    .innerJoin(schema.customers, eq(schema.bookings.customerId, schema.customers.id))
    .where(eq(schema.rebookOffers.tokenHash, hashToken(token)));
  if (row.offer.usedAt) return { enquiryId: row.offer.enquiryId!, duplicate: true, waitlist: data.bookable === false };

  const anglers = Math.min(30, Math.max(1, Math.round(input.anglers)));
  const nonAnglers = Math.min(20, Math.max(0, Math.round(input.nonAnglers)));
  const { id: enquiryId } = await createEnquiry(
    db,
    {
      source: "returning",
      firstName: row.customer.firstName,
      lastName: row.customer.lastName,
      email: row.customer.email,
      phone: row.customer.phone,
      arrivalDate: data.arrivalDate,
      lakePreference: row.booking.bookingType,
      anglers,
      nonAnglers,
      message: input.message?.trim() || null,
      shownBookable: data.bookable,
      waitlistRequested: data.bookable === false,
      idempotencyKey: `rebook-${row.offer.id}`,
    },
    { id: null, label: "returning customer" },
  );
  await db
    .update(schema.enquiries)
    .set({ rebookOfBookingId: row.booking.id, customerId: row.customer.id })
    .where(eq(schema.enquiries.id, enquiryId));
  await db
    .update(schema.rebookOffers)
    .set({ usedAt: now, enquiryId })
    .where(and(eq(schema.rebookOffers.id, row.offer.id)));
  await db.insert(schema.activity).values({
    action: "booking.rebook_requested",
    bookingId: row.booking.id,
    enquiryId,
    details: { arrivalDate: data.arrivalDate, anglers, nonAnglers },
    actorLabel: "customer",
  });
  return { enquiryId, duplicate: false, waitlist: data.bookable === false };
}
