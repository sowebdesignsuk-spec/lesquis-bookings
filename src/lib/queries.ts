/** Read-only queries for the staff screens. */
import { and, asc, desc, eq, gte, ilike, inArray, isNull, lte, ne, or, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { capacityFromSeason, paymentTotals, weekAllocations } from "@/lib/bookings/service";
import { type BookingType, checkFit, remaining } from "@/lib/capacity/engine";
import { effectiveStatus } from "@/lib/capacity/status";
import type { EnquiryStatus } from "@/lib/format";

/** Fully qualified so it can't be mistaken for p.id inside correlated subqueries. */
const BOOKING_ID = sql.raw('"bookings"."id"');

/* ---------- Enquiries ---------- */

export type EnquiryFilter = "open" | "mine" | "unassigned" | "waitlist" | "converted" | "closed" | "all";

export async function listEnquiries(filter: EnquiryFilter, userId: string, q?: string) {
  const e = schema.enquiries;
  const conds = [];
  if (filter === "open") conds.push(inArray(e.status, ["new", "contacted", "waiting_for_customer"]));
  if (filter === "mine") conds.push(and(eq(e.assignedToUserId, userId), ne(e.status, "converted"), ne(e.status, "closed")));
  if (filter === "unassigned") conds.push(and(isNull(e.assignedToUserId), inArray(e.status, ["new", "contacted", "waiting_for_customer", "waitlist"])));
  if (filter === "waitlist") conds.push(eq(e.status, "waitlist"));
  if (filter === "converted") conds.push(eq(e.status, "converted"));
  if (filter === "closed") conds.push(eq(e.status, "closed"));
  if (q?.trim()) {
    const like = `%${q.trim()}%`;
    conds.push(or(ilike(e.firstName, like), ilike(e.lastName, like), ilike(e.email, like), ilike(e.phone, like)));
  }
  return db()
    .select({
      enquiry: e,
      assignedEmail: schema.users.email,
      assignedName: schema.users.name,
    })
    .from(e)
    .leftJoin(schema.users, eq(e.assignedToUserId, schema.users.id))
    .where(conds.length ? and(...conds) : undefined)
    .orderBy(desc(e.createdAt))
    .limit(200);
}

export async function getEnquiry(id: string) {
  const [row] = await db()
    .select({ enquiry: schema.enquiries, assignedEmail: schema.users.email, assignedName: schema.users.name })
    .from(schema.enquiries)
    .leftJoin(schema.users, eq(schema.enquiries.assignedToUserId, schema.users.id))
    .where(eq(schema.enquiries.id, id));
  if (!row) return null;
  const [activity, booking] = await Promise.all([
    db().select().from(schema.activity).where(eq(schema.activity.enquiryId, id)).orderBy(desc(schema.activity.createdAt)),
    db()
      .select({ id: schema.bookings.id, reference: schema.bookings.reference })
      .from(schema.bookings)
      .where(eq(schema.bookings.enquiryId, id))
      .then((r) => r[0] ?? null),
  ]);
  return { ...row, activity, booking };
}

export async function enquiryCounts(userId: string) {
  const e = schema.enquiries;
  const [row] = await db()
    .select({
      newUnassigned: sql<number>`count(*) filter (where ${e.status} = 'new' and ${e.assignedToUserId} is null)::int`,
      open: sql<number>`count(*) filter (where ${e.status} in ('new','contacted','waiting_for_customer'))::int`,
      mine: sql<number>`count(*) filter (where ${e.assignedToUserId} = ${userId} and ${e.status} not in ('converted','closed'))::int`,
      waitlist: sql<number>`count(*) filter (where ${e.status} = 'waitlist')::int`,
      overdueFollowUps: sql<number>`count(*) filter (where ${e.followUpOn} < (now() at time zone 'Europe/London')::date and ${e.status} not in ('converted','closed'))::int`,
    })
    .from(e);
  return row;
}

/* ---------- Availability for staff ---------- */

export interface WeekFit {
  type: BookingType;
  fits: boolean;
  reason?: string;
}

/** For a week and party size: which booking types would fit right now, and what's left. */
export async function staffWeekCheck(arrivalDate: string, anglers: number) {
  const [week] = await db().select().from(schema.tripWeeks).where(eq(schema.tripWeeks.arrivalDate, arrivalDate));
  if (!week) return { week: null, fits: [] as WeekFit[], left: null };
  const [season] = await db().select().from(schema.seasons).where(eq(schema.seasons.year, week.seasonYear));
  const settings = capacityFromSeason(season);
  const allocations = await weekAllocations(db(), arrivalDate);
  const fits: WeekFit[] = (["draw", "bay", "elf", "elf_exclusive", "bay_exclusive"] as const).map((type) => {
    const r = checkFit(allocations, { type, anglers: Math.max(1, anglers) }, settings);
    return { type, fits: r.fits && week.open, reason: !week.open ? "Week closed" : r.violations[0]?.message };
  });
  return { week, fits, left: remaining(allocations, settings), settings };
}

/* ---------- Bookings ---------- */

export async function listBookings(opts: { q?: string; status?: string; from?: string; to?: string }) {
  const b = schema.bookings;
  const c = schema.customers;
  const conds = [];
  if (opts.status && opts.status !== "all") conds.push(eq(b.status, opts.status as never));
  if (opts.from) conds.push(gte(b.arrivalDate, opts.from));
  if (opts.to) conds.push(lte(b.arrivalDate, opts.to));
  if (opts.q?.trim()) {
    const like = `%${opts.q.trim()}%`;
    conds.push(
      or(
        ilike(b.reference, like),
        ilike(c.firstName, like),
        ilike(c.lastName, like),
        ilike(c.email, like),
        ilike(c.phone, like),
        sql`exists (select 1 from ${schema.passengers} p where p.booking_id = ${BOOKING_ID} and p.full_name ilike ${like})`,
      ),
    );
  }
  const rows = await db()
    .select({
      booking: b,
      customer: c,
      anglers: sql<number>`(select count(*)::int from ${schema.passengers} p where p.booking_id = ${BOOKING_ID} and p.role = 'angler')`,
      nonAnglers: sql<number>`(select count(*)::int from ${schema.passengers} p where p.booking_id = ${BOOKING_ID} and p.role = 'non_angler')`,
    })
    .from(b)
    .innerJoin(c, eq(b.customerId, c.id))
    .where(conds.length ? and(...conds) : undefined)
    .orderBy(asc(b.arrivalDate), asc(b.createdAt))
    .limit(300);
  const now = new Date();
  return rows.map((r) => ({ ...r, status: effectiveStatus(r.booking, now) }));
}

export async function getBooking(id: string) {
  const [row] = await db()
    .select({ booking: schema.bookings, customer: schema.customers })
    .from(schema.bookings)
    .innerJoin(schema.customers, eq(schema.bookings.customerId, schema.customers.id))
    .where(eq(schema.bookings.id, id));
  if (!row) return null;
  const [passengers, payments, activity, totals, enquiry, otherBookings, customerRequests] = await Promise.all([
    db().select().from(schema.passengers).where(eq(schema.passengers.bookingId, id)).orderBy(asc(schema.passengers.position)),
    db().select().from(schema.payments).where(eq(schema.payments.bookingId, id)).orderBy(desc(schema.payments.createdAt)),
    db().select().from(schema.activity).where(eq(schema.activity.bookingId, id)).orderBy(desc(schema.activity.createdAt)),
    paymentTotals(db(), id),
    row.booking.enquiryId
      ? db().select().from(schema.enquiries).where(eq(schema.enquiries.id, row.booking.enquiryId)).then((r) => r[0] ?? null)
      : Promise.resolve(null),
    db()
      .select({ id: schema.bookings.id, reference: schema.bookings.reference, arrivalDate: schema.bookings.arrivalDate, status: schema.bookings.status })
      .from(schema.bookings)
      .where(and(eq(schema.bookings.customerId, row.customer.id), ne(schema.bookings.id, id)))
      .orderBy(desc(schema.bookings.arrivalDate)),
    db()
      .select()
      .from(schema.customerRequests)
      .where(eq(schema.customerRequests.bookingId, id))
      .orderBy(desc(schema.customerRequests.createdAt)),
  ]);
  const pendingTransfers = await db()
    .select()
    .from(schema.paymentRequests)
    .where(
      and(
        eq(schema.paymentRequests.bookingId, id),
        eq(schema.paymentRequests.status, "open"),
        sql`${schema.paymentRequests.transferReportedAt} is not null`,
      ),
    );
  return {
    ...row,
    status: effectiveStatus(row.booking, new Date()),
    passengers,
    payments,
    activity,
    paidPence: totals.paidPence,
    enquiry,
    otherBookings,
    customerRequests,
    pendingTransfers,
  };
}

/* ---------- Weeks ---------- */

export async function seasonsList() {
  return db().select().from(schema.seasons).orderBy(desc(schema.seasons.year));
}

export async function weekBoard(year: number) {
  const [season] = await db().select().from(schema.seasons).where(eq(schema.seasons.year, year));
  if (!season) return null;
  const settings = capacityFromSeason(season);
  const weeks = await db()
    .select()
    .from(schema.tripWeeks)
    .where(eq(schema.tripWeeks.seasonYear, year))
    .orderBy(asc(schema.tripWeeks.arrivalDate));

  const enquiryCounts = await db()
    .select({
      arrivalDate: schema.enquiries.arrivalDate,
      open: sql<number>`count(*) filter (where ${schema.enquiries.status} in ('new','contacted','waiting_for_customer'))::int`,
      waitlist: sql<number>`count(*) filter (where ${schema.enquiries.status} = 'waitlist')::int`,
    })
    .from(schema.enquiries)
    .where(and(gte(schema.enquiries.arrivalDate, season.firstSaturday), lte(schema.enquiries.arrivalDate, season.lastSaturday)))
    .groupBy(schema.enquiries.arrivalDate);
  const byDate = new Map(enquiryCounts.map((r) => [r.arrivalDate, r]));

  const rows = await Promise.all(
    weeks.map(async (w) => {
      const allocations = await weekAllocations(db(), w.arrivalDate);
      return {
        week: w,
        left: remaining(allocations, settings),
        bookings: allocations.length,
        enquiries: byDate.get(w.arrivalDate)?.open ?? 0,
        waitlist: byDate.get(w.arrivalDate)?.waitlist ?? 0,
      };
    }),
  );
  return { season, settings, rows };
}

export async function weekDetail(arrivalDate: string) {
  const [week] = await db().select().from(schema.tripWeeks).where(eq(schema.tripWeeks.arrivalDate, arrivalDate));
  if (!week) return null;
  const [season] = await db().select().from(schema.seasons).where(eq(schema.seasons.year, week.seasonYear));
  const settings = capacityFromSeason(season);
  const allocations = await weekAllocations(db(), arrivalDate);

  const bookings = await db()
    .select({ booking: schema.bookings, customer: schema.customers })
    .from(schema.bookings)
    .innerJoin(schema.customers, eq(schema.bookings.customerId, schema.customers.id))
    .where(eq(schema.bookings.arrivalDate, arrivalDate))
    .orderBy(asc(schema.bookings.bookingType), asc(schema.bookings.createdAt));
  const now = new Date();
  const withStatus = bookings.map((r) => ({ ...r, status: effectiveStatus(r.booking, now) }));
  const activeIds = withStatus.filter((r) => !["cancelled", "expired"].includes(r.status)).map((r) => r.booking.id);

  const passengers = activeIds.length
    ? await db()
        .select()
        .from(schema.passengers)
        .where(inArray(schema.passengers.bookingId, activeIds))
        .orderBy(asc(schema.passengers.position))
    : [];

  const enquiries = await db()
    .select()
    .from(schema.enquiries)
    .where(
      and(
        eq(schema.enquiries.arrivalDate, arrivalDate),
        inArray(schema.enquiries.status, ["new", "contacted", "waiting_for_customer", "waitlist"] as EnquiryStatus[] as never),
      ),
    )
    .orderBy(asc(schema.enquiries.createdAt));

  return { week, season, settings, left: remaining(allocations, settings), bookings: withStatus, passengers, enquiries };
}

/* ---------- Today ---------- */

export async function todayData(userId: string) {
  const now = new Date();
  const in12h = new Date(now.getTime() + 12 * 3600_000);
  const b = schema.bookings;
  const c = schema.customers;
  const today = now.toLocaleDateString("en-CA", { timeZone: "Europe/London" });
  const in14 = new Date(now.getTime() + 14 * 86400_000).toLocaleDateString("en-CA", { timeZone: "Europe/London" });

  const { openCustomerRequests } = await import("@/lib/portal/service");
  const { transfersToCheck } = await import("@/lib/payments/service");
  const [counts, newEnquiries, holds, balances, nextWeek, requests] = await Promise.all([
    enquiryCounts(userId),
    db()
      .select()
      .from(schema.enquiries)
      .where(and(eq(schema.enquiries.status, "new"), isNull(schema.enquiries.assignedToUserId)))
      .orderBy(asc(schema.enquiries.createdAt))
      .limit(8),
    db()
      .select({ booking: b, customer: c })
      .from(b)
      .innerJoin(c, eq(b.customerId, c.id))
      .where(and(eq(b.status, "provisional"), lte(b.holdExpiresAt, in12h)))
      .orderBy(asc(b.holdExpiresAt))
      .limit(20),
    db()
      .select({
        booking: b,
        customer: c,
        paid: sql<number>`coalesce((select sum(case when p.kind = 'refund' then -p.amount_pence else p.amount_pence end) from ${schema.payments} p where p.booking_id = ${BOOKING_ID} and p.status = 'succeeded'), 0)::int`,
      })
      .from(b)
      .innerJoin(c, eq(b.customerId, c.id))
      .where(and(inArray(b.status, ["confirmed"]), lte(b.balanceDueOn, in14)))
      .orderBy(asc(b.balanceDueOn))
      .limit(20),
    db()
      .select({ arrivalDate: schema.tripWeeks.arrivalDate })
      .from(schema.tripWeeks)
      .where(and(gte(schema.tripWeeks.arrivalDate, today), eq(schema.tripWeeks.open, true)))
      .orderBy(asc(schema.tripWeeks.arrivalDate))
      .limit(1),
    openCustomerRequests(db(), 10),
  ]);
  const transfers = await transfersToCheck(db());

  return {
    counts,
    newEnquiries,
    holds: holds.map((h) => ({ ...h, status: effectiveStatus(h.booking, now) })),
    balances: balances.map((r) => ({ ...r, overdue: (r.booking.balanceDueOn ?? "") < today })),
    nextWeek: nextWeek[0]?.arrivalDate ?? null,
    requests,
    transfers,
    today,
  };
}
