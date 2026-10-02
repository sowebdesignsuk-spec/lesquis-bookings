/**
 * Customer portal data. Every function takes the signed-in customer's id and checks the
 * booking belongs to them — a customer can never see or change anyone else's booking.
 */
import { and, asc, desc, eq, sql } from "drizzle-orm";
import { type Database, schema } from "@/db";
import { BookingError, paymentTotals, todayIso } from "@/lib/bookings/service";
import { effectiveStatus } from "@/lib/capacity/status";
import type { PackageType } from "@/lib/pricing/season";

/** Customers can edit party names until this many days before arrival. */
export const NAME_CHANGES_CLOSE_DAYS = 7;
/** Maximum open change requests per booking (stops accidental floods). */
export const MAX_OPEN_REQUESTS = 5;

export async function customerBookings(db: Database, customerId: string) {
  const rows = await db
    .select()
    .from(schema.bookings)
    .where(eq(schema.bookings.customerId, customerId))
    .orderBy(desc(schema.bookings.arrivalDate));
  const now = new Date();
  return rows.map((b) => ({ ...b, effective: effectiveStatus(b, now) }));
}

export async function portalBooking(db: Database, customerId: string, bookingId: string) {
  if (!/^[0-9a-f-]{36}$/.test(bookingId)) return null;
  const [b] = await db
    .select()
    .from(schema.bookings)
    .where(and(eq(schema.bookings.id, bookingId), eq(schema.bookings.customerId, customerId)));
  if (!b) return null;
  const [passengers, totals, requests] = await Promise.all([
    db.select().from(schema.passengers).where(eq(schema.passengers.bookingId, b.id)).orderBy(asc(schema.passengers.position)),
    paymentTotals(db, b.id),
    db
      .select()
      .from(schema.customerRequests)
      .where(eq(schema.customerRequests.bookingId, b.id))
      .orderBy(desc(schema.customerRequests.createdAt)),
  ]);
  return { booking: b, status: effectiveStatus(b, new Date()), passengers, paidPence: totals.paidPence, requests };
}

/** ISO date `days` before `iso`. */
function minusDays(iso: string, days: number) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - days);
  return d.toISOString().slice(0, 10);
}

export function namesCloseOn(arrivalDate: string): string {
  return minusDays(arrivalDate, NAME_CHANGES_CLOSE_DAYS);
}

export function canEditNames(b: { arrivalDate: string; status: string }, today: string): boolean {
  if (!["provisional", "confirmed", "paid_in_full"].includes(b.status)) return false;
  return today <= namesCloseOn(b.arrivalDate);
}

/**
 * Update party names. Only names change — never the number of anglers, lake or week,
 * which go through a change request so staff can check availability.
 */
export async function updatePartyNames(
  db: Database,
  customer: { id: string; email: string },
  bookingId: string,
  names: Record<string, string>,
  now: Date = new Date(),
) {
  const data = await portalBooking(db, customer.id, bookingId);
  if (!data) throw new BookingError("Booking not found.");
  if (!canEditNames({ arrivalDate: data.booking.arrivalDate, status: data.status }, todayIso(now)))
    throw new BookingError("Names can no longer be changed online. Please call us and we'll update them for you.");

  const changes: Array<{ from: string | null; to: string | null }> = [];
  await db.transaction(async (tx) => {
    for (const p of data.passengers) {
      if (!(p.id in names)) continue;
      const next = names[p.id].trim().slice(0, 120) || null;
      if (next === p.fullName) continue;
      if (p.isLead && !next) throw new BookingError("The lead angler's name can't be blank.");
      await tx.update(schema.passengers).set({ fullName: next }).where(eq(schema.passengers.id, p.id));
      changes.push({ from: p.fullName, to: next });
    }
    if (changes.length)
      await tx.insert(schema.activity).values({
        action: "customer.names_updated",
        bookingId,
        details: { changes },
        actorLabel: `customer: ${customer.email}`,
      });
  });
  return changes.length;
}

export async function addCustomerRequest(db: Database, customer: { id: string; email: string }, bookingId: string, message: string) {
  const text = message.trim();
  if (text.length < 5) throw new BookingError("Please tell us what you'd like to change.");
  if (text.length > 2000) throw new BookingError("Please keep your message under 2,000 characters.");
  const data = await portalBooking(db, customer.id, bookingId);
  if (!data) throw new BookingError("Booking not found.");
  if (data.status === "cancelled") throw new BookingError("This booking is cancelled. Please call us.");
  const open = data.requests.filter((r) => r.status === "open").length;
  if (open >= MAX_OPEN_REQUESTS) throw new BookingError("You already have several requests waiting. We'll be in touch soon.");
  await db.insert(schema.customerRequests).values({ bookingId, message: text });
  await db.insert(schema.activity).values({
    action: "customer.request",
    bookingId,
    note: text,
    actorLabel: `customer: ${customer.email}`,
  });
}

export async function resolveCustomerRequest(db: Database, requestId: string, actor: { id: string; label: string }) {
  const [r] = await db
    .update(schema.customerRequests)
    .set({ status: "done", resolvedAt: new Date(), resolvedByUserId: actor.id })
    .where(and(eq(schema.customerRequests.id, requestId), eq(schema.customerRequests.status, "open")))
    .returning();
  if (!r) throw new BookingError("That request has already been dealt with.");
  await db.insert(schema.activity).values({
    action: "customer.request_done",
    bookingId: r.bookingId,
    actorUserId: actor.id,
    actorLabel: actor.label,
  });
  return r.bookingId;
}

export async function openCustomerRequests(db: Database, limit = 20) {
  return db
    .select({ request: schema.customerRequests, reference: schema.bookings.reference, bookingId: schema.bookings.id })
    .from(schema.customerRequests)
    .innerJoin(schema.bookings, eq(schema.customerRequests.bookingId, schema.bookings.id))
    .where(eq(schema.customerRequests.status, "open"))
    .orderBy(asc(schema.customerRequests.createdAt))
    .limit(limit);
}

export async function countOpenCustomerRequests(db: Database) {
  const [{ n }] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(schema.customerRequests)
    .where(eq(schema.customerRequests.status, "open"));
  return n;
}

/* ---------- Trip information ---------- */

export const TRIP_INFO_KEYS: Record<PackageType, string> = {
  full_package: "trip_info_full_package",
  self_drive: "trip_info_self_drive",
};

/** Starting text, taken from lesquis.com (October 2026). Admins edit it in Settings. */
export const DEFAULT_TRIP_INFO: Record<PackageType, string> = {
  full_package: `Your coach leaves from our secure pick-up point in Sidcup at 11:30pm on the Friday before your holiday. Please arrive in good time with your tackle and luggage.

The journey takes about 8 hours: around an hour to Dover, an hour and a half on the ferry, then about four and a half hours from Calais. We usually arrive at Les Quis at about 9:30am on Saturday.

Your food package includes breakfast and a two-course evening meal each day, with tea and coffee throughout.

We recommend around 25kg of bait for the week. You can order Les Quis boilies from our bait store before you travel.

Swims are chosen by draw on arrival: each angler draws a number and picks their swim in that order.`,
  self_drive: `Please aim to arrive on Saturday morning. Les Quis is about four and a half hours' drive from Calais.

The optional food package includes breakfast and a two-course evening meal each day, with tea and coffee throughout.

We recommend around 25kg of bait for the week. You can order Les Quis boilies from our bait store before you travel.

Swims are chosen by draw on arrival: each angler draws a number and picks their swim in that order.`,
};

export async function tripInfo(db: Database, pkg: PackageType): Promise<string> {
  const [row] = await db.select().from(schema.contentBlocks).where(eq(schema.contentBlocks.key, TRIP_INFO_KEYS[pkg]));
  return row?.body ?? DEFAULT_TRIP_INFO[pkg];
}

export async function saveTripInfo(db: Database, pkg: PackageType, body: string, actor: { id: string; label: string }) {
  const text = body.trim();
  if (text.length > 10_000) throw new BookingError("That's too long — please keep it under 10,000 characters.");
  await db
    .insert(schema.contentBlocks)
    .values({ key: TRIP_INFO_KEYS[pkg], body: text, updatedByUserId: actor.id })
    .onConflictDoUpdate({ target: schema.contentBlocks.key, set: { body: text, updatedByUserId: actor.id } });
  await db.insert(schema.activity).values({
    action: "settings.trip_info_updated",
    details: { package: pkg },
    actorUserId: actor.id,
    actorLabel: actor.label,
  });
}
