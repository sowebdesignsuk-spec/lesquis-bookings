/**
 * Morning summary email for office staff: what needs doing today, with links.
 * Sent once a day to every active admin and booking-staff user.
 */
import { and, asc, eq, gte, inArray, lt, lte, sql } from "drizzle-orm";
import { type Database, schema } from "@/db";
import { todayIso } from "@/lib/bookings/service";
import { sendEmail } from "@/lib/email/send";
import { type DigestSection, staffDigestEmail } from "@/lib/email/templates";
import { dateShort, money, plural } from "@/lib/format";
import { transfersToCheck } from "@/lib/payments/service";
import { appUrl } from "@/lib/payments/stripe";
import { openCustomerRequests } from "@/lib/portal/service";

const londonTime = (d: Date) => d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/London" });
const ageText = (from: Date, now: Date) => {
  const h = Math.floor((now.getTime() - from.getTime()) / 3600_000);
  return h >= 48 ? `${Math.floor(h / 24)} days` : `${h} hours`;
};

export async function buildStaffDigest(db: Database, now: Date = new Date()) {
  const base = appUrl();
  const today = todayIso(now);
  const dayAgo = new Date(now.getTime() - 24 * 3600_000);
  const tomorrow = new Date(now.getTime() + 24 * 3600_000);
  const b = schema.bookings;
  const c = schema.customers;

  const [waiting, rebooks, holds, transfers, requests, overdue, nextWeek] = await Promise.all([
    db
      .select()
      .from(schema.enquiries)
      .where(and(eq(schema.enquiries.status, "new"), lt(schema.enquiries.createdAt, dayAgo)))
      .orderBy(asc(schema.enquiries.createdAt)),
    db
      .select()
      .from(schema.enquiries)
      .where(
        and(
          eq(schema.enquiries.source, "returning"),
          inArray(schema.enquiries.status, ["new", "waitlist"]),
          gte(schema.enquiries.createdAt, dayAgo),
        ),
      ),
    db
      .select({ booking: b, customer: c })
      .from(b)
      .innerJoin(c, eq(b.customerId, c.id))
      .where(and(eq(b.status, "provisional"), gte(b.holdExpiresAt, now), lte(b.holdExpiresAt, tomorrow)))
      .orderBy(asc(b.holdExpiresAt)),
    transfersToCheck(db),
    openCustomerRequests(db, 50),
    db
      .select({
        booking: b,
        customer: c,
        paid: sql<number>`coalesce((select sum(case when p.kind = 'refund' then -p.amount_pence else p.amount_pence end) from ${schema.payments} p where p.booking_id = ${sql.raw('"bookings"."id"')} and p.status = 'succeeded'), 0)::int`,
      })
      .from(b)
      .innerJoin(c, eq(b.customerId, c.id))
      .where(and(eq(b.status, "confirmed"), lt(b.balanceDueOn, today)))
      .orderBy(asc(b.balanceDueOn)),
    db
      .select({
        arrivalDate: b.arrivalDate,
        bookings: sql<number>`count(distinct ${b.id})::int`,
        anglers: sql<number>`count(${schema.passengers.id}) filter (where ${schema.passengers.role} = 'angler')::int`,
      })
      .from(b)
      .leftJoin(schema.passengers, eq(schema.passengers.bookingId, b.id))
      .where(and(gte(b.arrivalDate, today), inArray(b.status, ["confirmed", "paid_in_full"])))
      .groupBy(b.arrivalDate)
      .orderBy(asc(b.arrivalDate))
      .limit(1),
  ]);

  const sections: DigestSection[] = [
    {
      title: "Enquiries waiting over 24 hours",
      items: waiting.map((e) => ({
        text: `${e.firstName} ${e.lastName}${e.arrivalDate ? ` · Sat ${dateShort(e.arrivalDate)}` : ""} · ${plural(e.anglers, "angler")} · waiting ${ageText(e.createdAt, now)}`,
        href: `${base}/enquiries/${e.id}`,
      })),
      empty: "None — every enquiry has been picked up.",
    },
    {
      title: "Returning customers asking to rebook",
      items: rebooks.map((e) => ({
        text: `${e.firstName} ${e.lastName}${e.arrivalDate ? ` · Sat ${dateShort(e.arrivalDate)}` : ""} · ${plural(e.anglers, "angler")}`,
        href: `${base}/enquiries/${e.id}`,
      })),
    },
    {
      title: "Holds ending in the next 24 hours",
      items: holds.map(({ booking, customer }) => ({
        text: `${booking.reference} · ${customer.firstName} ${customer.lastName} · ends ${londonTime(booking.holdExpiresAt!)}`,
        href: `${base}/bookings/${booking.id}`,
      })),
    },
    {
      title: "Bank transfers to check",
      items: transfers.map(({ request, booking, customer }) => ({
        text: `${booking.reference} · ${customer.firstName} ${customer.lastName} · ${money(request.transferReportedPence ?? 0)}`,
        href: `${base}/bookings/${booking.id}`,
      })),
    },
    {
      title: "Customer requests",
      items: requests.map((r) => ({ text: `${r.reference}: ${r.request.message.slice(0, 80)}`, href: `${base}/bookings/${r.bookingId}` })),
    },
    {
      title: "Balances overdue",
      items: overdue
        .filter((r) => r.booking.quotedTotalPence - r.paid > 0)
        .map(({ booking, customer, paid }) => ({
          text: `${booking.reference} · ${customer.firstName} ${customer.lastName} · ${money(booking.quotedTotalPence - paid)} (due ${dateShort(booking.balanceDueOn!)})`,
          href: `${base}/bookings/${booking.id}`,
        })),
    },
    {
      title: "Next arrivals",
      items: nextWeek.map((w) => ({
        text: `Sat ${dateShort(w.arrivalDate)}: ${plural(w.bookings, "booking")}, ${plural(w.anglers, "angler")}`,
        href: `${base}/weeks/${w.arrivalDate}`,
      })),
    },
  ];
  const date = now.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "Europe/London" });
  return staffDigestEmail({ date, sections, appUrl: base });
}

export async function sendStaffDigest(db: Database, now: Date = new Date()) {
  const staff = await db
    .select({ email: schema.users.email })
    .from(schema.users)
    .where(and(eq(schema.users.active, true), inArray(schema.users.role, ["admin", "staff"])));
  if (!staff.length) return 0;
  const startOfDay = new Date(`${todayIso(now)}T00:00:00Z`);
  const mail = await buildStaffDigest(db, now);
  let sent = 0;
  for (const { email } of staff) {
    const [{ n }] = await db
      .select({ n: sql<number>`count(*)::int` })
      .from(schema.emailLog)
      .where(and(eq(schema.emailLog.template, "staff_digest"), eq(schema.emailLog.toEmail, email), gte(schema.emailLog.createdAt, startOfDay)));
    if (n) continue;
    const r = await sendEmail({ to: email, ...mail });
    if (!r.ok) continue;
    await db.insert(schema.emailLog).values({ toEmail: email, template: "staff_digest", subject: mail.subject, providerMessageId: r.id ?? null });
    sent++;
  }
  return sent;
}
