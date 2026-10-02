/** Customers: search, profile (bookings, enquiries, bait orders) and contact details. */
import { and, desc, eq, ilike, inArray, or, sql } from "drizzle-orm";
import { type Database, schema } from "@/db";
import { effectiveStatus } from "@/lib/capacity/status";

export type CustomerFilter = "all" | "upcoming" | "returning" | "no_bookings";

const BOOKED = ["confirmed", "paid_in_full", "completed"];

export async function listCustomers(db: Database, opts: { q?: string; filter?: CustomerFilter; today: string }) {
  const c = schema.customers;
  const b = schema.bookings;
  const q = opts.q?.trim();
  const conds = [];
  if (q) {
    const like = `%${q}%`;
    // Name, email, phone, a booking reference or anyone named on one of their bookings.
    conds.push(
      or(
        ilike(sql`${c.firstName} || ' ' || ${c.lastName}`, like),
        ilike(c.email, like),
        ilike(c.phone, like),
        sql`exists (select 1 from ${b} bb where bb.customer_id = ${sql.raw('"customers"."id"')} and bb.reference ilike ${like})`,
        sql`exists (select 1 from ${b} bb join ${schema.passengers} p on p.booking_id = bb.id where bb.customer_id = ${sql.raw('"customers"."id"')} and p.full_name ilike ${like})`,
      ),
    );
  }
  const rows = await db
    .select({
      customer: c,
      bookings: sql<number>`count(${b.id}) filter (where ${b.status} not in ('cancelled','expired'))::int`,
      trips: sql<number>`count(${b.id}) filter (where ${b.status} in ('confirmed','paid_in_full','completed'))::int`,
      lastArrival: sql<string | null>`max(${b.arrivalDate}) filter (where ${b.status} not in ('cancelled','expired') and ${b.arrivalDate} < ${opts.today})`,
      nextArrival: sql<string | null>`min(${b.arrivalDate}) filter (where ${b.status} not in ('cancelled','expired') and ${b.arrivalDate} >= ${opts.today})`,
      valuePence: sql<number>`coalesce(sum(${b.quotedTotalPence}) filter (where ${b.status} in ('confirmed','paid_in_full','completed')), 0)::int`,
    })
    .from(c)
    .leftJoin(b, eq(b.customerId, c.id))
    .where(conds.length ? and(...conds) : undefined)
    .groupBy(c.id)
    .orderBy(sql`min(${b.arrivalDate}) filter (where ${b.status} not in ('cancelled','expired') and ${b.arrivalDate} >= ${opts.today}) nulls last`, desc(c.createdAt))
    .limit(300);
  switch (opts.filter) {
    case "upcoming":
      return rows.filter((r) => r.nextArrival);
    case "returning":
      return rows.filter((r) => r.trips >= 2);
    case "no_bookings":
      return rows.filter((r) => r.bookings === 0);
    default:
      return rows;
  }
}

export async function getCustomer(db: Database, id: string, now: Date = new Date()) {
  const [customer] = await db.select().from(schema.customers).where(eq(schema.customers.id, id));
  if (!customer) return null;
  const email = customer.email.toLowerCase();
  const [bookings, enquiries, bait] = await Promise.all([
    db
      .select({
        booking: schema.bookings,
        anglers: sql<number>`(select count(*)::int from ${schema.passengers} p where p.booking_id = ${sql.raw('"bookings"."id"')} and p.role = 'angler')`,
        nonAnglers: sql<number>`(select count(*)::int from ${schema.passengers} p where p.booking_id = ${sql.raw('"bookings"."id"')} and p.role = 'non_angler')`,
        paid: sql<number>`coalesce((select sum(case when pm.kind = 'refund' then -pm.amount_pence else pm.amount_pence end) from ${schema.payments} pm where pm.booking_id = ${sql.raw('"bookings"."id"')} and pm.status = 'succeeded'), 0)::int`,
      })
      .from(schema.bookings)
      .where(eq(schema.bookings.customerId, id))
      .orderBy(desc(schema.bookings.arrivalDate)),
    db
      .select()
      .from(schema.enquiries)
      .where(or(eq(schema.enquiries.customerId, id), sql`lower(${schema.enquiries.email}) = ${email}`))
      .orderBy(desc(schema.enquiries.createdAt)),
    db.select().from(schema.baitOrders).where(sql`lower(${schema.baitOrders.email}) = ${email}`).orderBy(desc(schema.baitOrders.orderedAt)),
  ]);
  const bookingIds = bookings.map((r) => r.booking.id);
  const bookingBait = bookingIds.length ? await db.select().from(schema.baitOrders).where(inArray(schema.baitOrders.bookingId, bookingIds)) : [];
  const baitOrders = [...new Map([...bait, ...bookingBait].map((o) => [o.id, o])).values()];
  const withStatus = bookings.map((r) => ({ ...r, status: effectiveStatus(r.booking, now) }));
  const booked = withStatus.filter((r) => BOOKED.includes(r.status));
  return {
    customer,
    bookings: withStatus,
    enquiries,
    baitOrders,
    totals: {
      trips: booked.length,
      valuePence: booked.reduce((n, r) => n + r.booking.quotedTotalPence, 0),
      paidPence: withStatus.reduce((n, r) => n + r.paid, 0),
      outstandingPence: withStatus
        .filter((r) => ["confirmed", "paid_in_full", "provisional"].includes(r.status))
        .reduce((n, r) => n + Math.max(0, r.booking.quotedTotalPence - r.paid), 0),
    },
  };
}

export class CustomerError extends Error {}

export async function updateCustomer(
  db: Database,
  id: string,
  input: { firstName: string; lastName: string; email: string; phone?: string | null; notes?: string | null },
  actor: { id: string | null; label: string },
) {
  const email = input.email.trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new CustomerError("Enter a valid email address.");
  if (!input.firstName.trim() || !input.lastName.trim()) throw new CustomerError("Enter a first and last name.");
  const [clash] = await db
    .select({ id: schema.customers.id })
    .from(schema.customers)
    .where(and(sql`lower(${schema.customers.email}) = ${email}`, sql`${schema.customers.id} <> ${id}`));
  if (clash) throw new CustomerError("Another customer already uses that email address.");
  const [before] = await db.select().from(schema.customers).where(eq(schema.customers.id, id));
  if (!before) throw new CustomerError("Customer not found.");
  const next = {
    firstName: input.firstName.trim(),
    lastName: input.lastName.trim(),
    email,
    phone: input.phone?.trim() || null,
    notes: input.notes?.trim().slice(0, 4000) || null,
  };
  await db.update(schema.customers).set(next).where(eq(schema.customers.id, id));
  const changed = (Object.keys(next) as Array<keyof typeof next>).filter((k) => (before[k] ?? null) !== next[k]);
  if (changed.length)
    await db.insert(schema.activity).values({
      action: "customer.updated",
      details: { customerId: id, changed },
      actorUserId: actor.id,
      actorLabel: actor.label,
    });
  return { changed };
}
