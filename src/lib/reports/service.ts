/**
 * Season reports: occupancy, money and where bookings come from.
 * Staff-only — these numbers are never shown publicly.
 */
import { and, eq, gte, inArray, lt, sql } from "drizzle-orm";
import { type Database, schema } from "@/db";
import { allocationsByWeek, capacityFromSeason, todayIso } from "@/lib/bookings/service";
import { remaining } from "@/lib/capacity/engine";
import { type Attribution, sourceLabel } from "@/lib/tracking/meta";

const BOOKED = ["confirmed", "paid_in_full", "completed"] as const;

/* ---------- Sources (pure, tested) ---------- */

export interface SourceInput {
  source: string;
  attribution: Attribution | null;
  /** The booking this enquiry became, if any. */
  bookingStatus: string | null;
  bookingValuePence: number | null;
}

export interface SourceRow {
  label: string;
  /** "facebook" rows get the Facebook styling and a subtotal. */
  group: "facebook" | "web" | "returning" | "phone" | "email" | "staff" | "direct";
  enquiries: number;
  booked: number;
  valuePence: number;
}

export function sourceOf(e: Pick<SourceInput, "source" | "attribution">): Pick<SourceRow, "label" | "group"> {
  switch (e.source) {
    case "website": {
      const label = sourceLabel(e.attribution);
      if (label && /^(Facebook|Instagram)/.test(label)) return { label, group: "facebook" };
      return { label: label ? `Website · ${label}` : "Website (direct)", group: "web" };
    }
    case "returning":
      return { label: "Returning customer (rebook link)", group: "returning" };
    case "phone":
      return { label: "Phone", group: "phone" };
    case "email":
      return { label: "Email", group: "email" };
    default:
      return { label: "Added by staff", group: "staff" };
  }
}

export function groupSources(rows: SourceInput[], directBookings: { count: number; valuePence: number }): SourceRow[] {
  const map = new Map<string, SourceRow>();
  for (const r of rows) {
    const { label, group } = sourceOf(r);
    const row = map.get(label) ?? { label, group, enquiries: 0, booked: 0, valuePence: 0 };
    row.enquiries += 1;
    if (r.bookingStatus && (BOOKED as readonly string[]).includes(r.bookingStatus)) {
      row.booked += 1;
      row.valuePence += r.bookingValuePence ?? 0;
    }
    map.set(label, row);
  }
  const out = [...map.values()].sort((a, b) => b.valuePence - a.valuePence || b.enquiries - a.enquiries);
  if (directBookings.count)
    out.push({ label: "Booked directly (no enquiry)", group: "direct", enquiries: 0, booked: directBookings.count, valuePence: directBookings.valuePence });
  return out;
}

/* ---------- Season report ---------- */

export async function seasonReport(db: Database, year: number, now: Date = new Date()) {
  const [season] = await db.select().from(schema.seasons).where(eq(schema.seasons.year, year));
  if (!season) return null;
  const today = todayIso(now);
  const settings = capacityFromSeason(season);
  const from = `${year}-01-01`;
  const to = `${year + 1}-01-01`;

  const [weeks, allocations, bookings, paid, enquiries] = await Promise.all([
    db.select().from(schema.tripWeeks).where(eq(schema.tripWeeks.seasonYear, year)),
    allocationsByWeek(db, season.firstSaturday, season.lastSaturday, now),
    db
      .select({ booking: schema.bookings, customer: schema.customers })
      .from(schema.bookings)
      .innerJoin(schema.customers, eq(schema.bookings.customerId, schema.customers.id))
      .where(and(gte(schema.bookings.arrivalDate, from), lt(schema.bookings.arrivalDate, to))),
    db
      .select({
        bookingId: schema.payments.bookingId,
        paid: sql<number>`coalesce(sum(case when ${schema.payments.kind} = 'refund' then -${schema.payments.amountPence} else ${schema.payments.amountPence} end), 0)::int`,
      })
      .from(schema.payments)
      .innerJoin(schema.bookings, eq(schema.payments.bookingId, schema.bookings.id))
      .where(and(eq(schema.payments.status, "succeeded"), gte(schema.bookings.arrivalDate, from), lt(schema.bookings.arrivalDate, to)))
      .groupBy(schema.payments.bookingId),
    db
      .select({
        source: schema.enquiries.source,
        attribution: schema.enquiries.attribution,
        bookingStatus: schema.bookings.status,
        bookingValuePence: schema.bookings.quotedTotalPence,
      })
      .from(schema.enquiries)
      .leftJoin(schema.bookings, eq(schema.bookings.enquiryId, schema.enquiries.id))
      .where(and(gte(schema.enquiries.arrivalDate, from), lt(schema.enquiries.arrivalDate, to))),
  ]);

  /* Occupancy */
  const weekRows = weeks
    .sort((a, b) => a.arrivalDate.localeCompare(b.arrivalDate))
    .map((w) => {
      const left = remaining(allocations.get(w.arrivalDate) ?? [], settings);
      const capacity = settings.drawPool + settings.bay;
      return { week: w, anglers: left.totals.totalAnglers, capacity, left };
    });
  const openWeeks = weekRows.filter((r) => r.week.open);
  const anglersBooked = openWeeks.reduce((n, r) => n + r.anglers, 0);
  const anglerCapacity = openWeeks.reduce((n, r) => n + r.capacity, 0);
  const fullWeeks = openWeeks.filter((r) => r.left.draw === 0 && r.left.bay === 0).length;

  /* Money */
  const paidBy = new Map(paid.map((p) => [p.bookingId, p.paid]));
  let bookedValue = 0;
  let onHoldValue = 0;
  let received = 0;
  let outstanding = 0;
  let overdue = 0;
  const overdueList: Array<{ id: string; reference: string; name: string; owedPence: number; dueOn: string }> = [];
  for (const { booking: b, customer: c } of bookings) {
    const p = paidBy.get(b.id) ?? 0;
    received += p;
    if ((BOOKED as readonly string[]).includes(b.status)) {
      bookedValue += b.quotedTotalPence;
      const owed = Math.max(0, b.quotedTotalPence - p);
      outstanding += owed;
      if (owed > 0 && b.balanceDueOn && b.balanceDueOn < today && b.status === "confirmed") {
        overdue += owed;
        overdueList.push({ id: b.id, reference: b.reference, name: `${c.firstName} ${c.lastName}`, owedPence: owed, dueOn: b.balanceDueOn });
      }
    } else if (b.status === "provisional" && (!b.holdExpiresAt || b.holdExpiresAt > now)) {
      onHoldValue += b.quotedTotalPence;
    }
  }

  /* Sources */
  const direct = bookings.filter(({ booking: b }) => !b.enquiryId && (BOOKED as readonly string[]).includes(b.status));
  const sources = groupSources(
    enquiries.map((e) => ({ ...e, attribution: (e.attribution as Attribution | null) ?? null })),
    { count: direct.length, valuePence: direct.reduce((n, d) => n + d.booking.quotedTotalPence, 0) },
  );

  return {
    season,
    settings,
    weeks: weekRows,
    occupancy: { anglersBooked, anglerCapacity, fullWeeks, openWeeks: openWeeks.length },
    money: { bookedValue, onHoldValue, received, outstanding, overdue, overdueList: overdueList.sort((a, b) => a.dueOn.localeCompare(b.dueOn)) },
    sources,
    rebooking: await rebookingReport(db, year),
  };
}

/** Last season's customers: have they rebooked for this season? */
export async function rebookingReport(db: Database, year: number) {
  const lastYear = await db
    .select({ booking: schema.bookings, customer: schema.customers })
    .from(schema.bookings)
    .innerJoin(schema.customers, eq(schema.bookings.customerId, schema.customers.id))
    .where(
      and(
        inArray(schema.bookings.status, [...BOOKED]),
        gte(schema.bookings.arrivalDate, `${year - 1}-01-01`),
        lt(schema.bookings.arrivalDate, `${year}-01-01`),
      ),
    );
  if (!lastYear.length) return null;
  const customerIds = [...new Set(lastYear.map((r) => r.customer.id))];
  const [thisYear, asked] = await Promise.all([
    db
      .select({ customerId: schema.bookings.customerId, id: schema.bookings.id, status: schema.bookings.status })
      .from(schema.bookings)
      .where(
        and(
          inArray(schema.bookings.customerId, customerIds),
          inArray(schema.bookings.status, ["provisional", ...BOOKED]),
          gte(schema.bookings.arrivalDate, `${year}-01-01`),
          lt(schema.bookings.arrivalDate, `${year + 1}-01-01`),
        ),
      ),
    db
      .select({ customerId: schema.enquiries.customerId, id: schema.enquiries.id, email: schema.enquiries.email })
      .from(schema.enquiries)
      .where(
        and(
          eq(schema.enquiries.source, "returning"),
          gte(schema.enquiries.arrivalDate, `${year}-01-01`),
          lt(schema.enquiries.arrivalDate, `${year + 1}-01-01`),
        ),
      ),
  ]);
  const seen = new Set<string>();
  const rows = lastYear
    .sort((a, b) => a.booking.arrivalDate.localeCompare(b.booking.arrivalDate))
    .filter((r) => (seen.has(r.customer.id) ? false : (seen.add(r.customer.id), true)))
    .map(({ booking: b, customer: c }) => {
      const rebooked = thisYear.find((t) => t.customerId === c.id);
      const enquiry = asked.find((a) => a.customerId === c.id || a.email.toLowerCase() === c.email.toLowerCase());
      return {
        customerId: c.id,
        name: `${c.firstName} ${c.lastName}`,
        lastBookingId: b.id,
        lastArrival: b.arrivalDate,
        state: rebooked ? ("rebooked" as const) : enquiry ? ("asked" as const) : ("not_yet" as const),
        href: rebooked ? `/bookings/${rebooked.id}` : enquiry ? `/enquiries/${enquiry.id}` : `/bookings/${b.id}`,
      };
    });
  return {
    customers: rows.length,
    rebooked: rows.filter((r) => r.state === "rebooked").length,
    asked: rows.filter((r) => r.state === "asked").length,
    rows,
  };
}
