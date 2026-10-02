/** Gather everything a booking confirmation or invoice shows. */
import { and, asc, eq } from "drizzle-orm";
import { type Database, schema } from "@/db";
import { effectiveStatus } from "@/lib/capacity/status";
import { BOOKING_TYPE_LABELS } from "@/lib/format";
import { getPaymentSettings } from "@/lib/payments/settings";
import { calculateQuote } from "@/lib/pricing/quote";
import { departureDate, PACKAGE_LABELS } from "@/lib/pricing/season";
import { getBusinessDetails } from "./settings";

export type DocumentKind = "confirmation" | "invoice";

export interface DocumentLine {
  label: string;
  quantity: number | null;
  unitPence: number | null;
  totalPence: number;
}

export async function loadDocumentData(db: Database, bookingId: string, now: Date = new Date()) {
  const [row] = await db
    .select({ booking: schema.bookings, customer: schema.customers })
    .from(schema.bookings)
    .innerJoin(schema.customers, eq(schema.bookings.customerId, schema.customers.id))
    .where(eq(schema.bookings.id, bookingId));
  if (!row) return null;
  const { booking: b, customer: c } = row;
  const [passengers, payments, [price], business, paymentSettings] = await Promise.all([
    db.select().from(schema.passengers).where(eq(schema.passengers.bookingId, b.id)).orderBy(asc(schema.passengers.position)),
    db
      .select()
      .from(schema.payments)
      .where(and(eq(schema.payments.bookingId, b.id), eq(schema.payments.status, "succeeded")))
      .orderBy(asc(schema.payments.createdAt)),
    db
      .select()
      .from(schema.prices)
      .where(and(eq(schema.prices.seasonYear, Number(b.arrivalDate.slice(0, 4))), eq(schema.prices.packageType, b.packageType))),
    getBusinessDetails(db),
    getPaymentSettings(db),
  ]);

  const anglers = passengers.filter((p) => p.role === "angler").length;
  const nonAnglers = passengers.filter((p) => p.role === "non_angler").length;

  // Itemise from the season's prices; if they've changed since booking, show the agreed total as one line.
  let lines: DocumentLine[] = [];
  if (price) {
    const q = calculateQuote({ ...price }, { bookingType: b.bookingType, anglers, nonAnglers, adjustmentPence: b.adjustmentPence });
    if (q.totalPence === b.quotedTotalPence) {
      lines = q.lines.map((l) => ({ label: l.label, quantity: l.quantity, unitPence: l.unitPence, totalPence: l.totalPence }));
      if (b.adjustmentPence)
        lines.push({ label: `Adjustment${b.adjustmentReason ? ` — ${b.adjustmentReason}` : ""}`, quantity: null, unitPence: null, totalPence: b.adjustmentPence });
    }
  }
  if (!lines.length)
    lines = [
      {
        label: `${PACKAGE_LABELS[b.packageType]} — ${anglers} angler${anglers === 1 ? "" : "s"}${nonAnglers ? `, ${nonAnglers} non-angler${nonAnglers === 1 ? "" : "s"}` : ""}`,
        quantity: null,
        unitPence: null,
        totalPence: b.quotedTotalPence,
      },
    ];

  const paid = payments.reduce((n, p) => n + (p.kind === "refund" ? -p.amountPence : p.amountPence), 0);
  return {
    business,
    bank: paymentSettings.bank,
    booking: b,
    status: effectiveStatus(b, now),
    customer: c,
    trip: {
      arrival: b.arrivalDate,
      departure: departureDate(b.arrivalDate),
      packageLabel: PACKAGE_LABELS[b.packageType],
      lake: BOOKING_TYPE_LABELS[b.bookingType],
    },
    party: passengers.map((p) => ({ name: p.fullName, role: p.role, isLead: p.isLead })),
    lines,
    totalPence: b.quotedTotalPence,
    payments: payments.map((p) => ({
      date: p.paidAt ?? p.createdAt,
      label: p.kind === "refund" ? "Refund" : p.kind === "deposit" ? "Deposit" : p.kind === "balance" ? "Balance" : "Payment",
      method: p.method,
      amountPence: p.kind === "refund" ? -p.amountPence : p.amountPence,
    })),
    paidPence: paid,
    outstandingPence: Math.max(0, b.quotedTotalPence - paid),
    issuedOn: now,
  };
}

export type DocumentData = NonNullable<Awaited<ReturnType<typeof loadDocumentData>>>;
