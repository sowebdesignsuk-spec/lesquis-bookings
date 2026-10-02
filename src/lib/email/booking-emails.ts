/**
 * Emails about a booking: payment links, receipts, confirmations and reminders.
 * Every email sent is logged (email_log) and shown on the booking's timeline.
 * If email isn't configured, nothing is sent and the caller gets the payment link to share.
 */
import { asc, eq } from "drizzle-orm";
import { type Database, schema } from "@/db";
import { type Actor, BookingError, paymentTotals } from "@/lib/bookings/service";
import { BOOKING_TYPE_LABELS, dateLong, money } from "@/lib/format";
import { createPaymentRequest, type RequestKind } from "@/lib/payments/service";
import { appUrl } from "@/lib/payments/stripe";
import { departureDate, PACKAGE_LABELS } from "@/lib/pricing/season";
import { type OutgoingEmail, sendEmail } from "./send";
import { bookingConfirmationEmail, paymentReceiptEmail, paymentRequestEmail, withPortalLink } from "./templates";

export interface EmailOutcome {
  sent: boolean;
  error?: string;
}

async function loadBooking(db: Database, bookingId: string) {
  const [row] = await db
    .select({ booking: schema.bookings, customer: schema.customers })
    .from(schema.bookings)
    .innerJoin(schema.customers, eq(schema.bookings.customerId, schema.customers.id))
    .where(eq(schema.bookings.id, bookingId));
  if (!row) throw new BookingError("Booking not found.");
  return row;
}

export async function deliver(
  db: Database,
  bookingId: string,
  template: string,
  email: OutgoingEmail,
  actor: Actor,
): Promise<EmailOutcome> {
  const result = await sendEmail(withPortalLink(email, `${appUrl()}/my`));
  if (!result.ok) return { sent: false, error: result.error };
  await db.insert(schema.emailLog).values({
    bookingId,
    toEmail: email.to,
    template,
    subject: email.subject,
    providerMessageId: result.id ?? null,
    sentByUserId: actor.id,
  });
  await db.insert(schema.activity).values({
    action: "email.sent",
    bookingId,
    details: { template, to: email.to, subject: email.subject },
    actorUserId: actor.id,
    actorLabel: actor.label,
  });
  return { sent: true };
}

const londonDateTime = (d: Date) =>
  d.toLocaleString("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/London" });

/** Create a fresh payment link and (if email is set up) email it to the lead contact. */
export async function sendPaymentRequest(
  db: Database,
  bookingId: string,
  kind: RequestKind,
  actor: Actor,
  options: { email: boolean; template?: string; reminder?: boolean } = { email: true },
): Promise<EmailOutcome & { link: string; owedPence: number }> {
  const { token, owedPence } = await createPaymentRequest(db, bookingId, kind, actor);
  const link = `${appUrl()}/pay/${token}`;
  if (!options.email) return { sent: false, link, owedPence };
  const { booking: b, customer: c } = await loadBooking(db, bookingId);
  const { getPaymentSettings, cardAllowed } = await import("@/lib/payments/settings");
  const { getStripe } = await import("@/lib/payments/stripe");
  const settings = await getPaymentSettings(db);
  const mail = paymentRequestEmail({
    bank: settings.bank,
    cardOffered: cardAllowed(settings.cardMode, kind === "deposit" ? "deposit" : "full", !!getStripe()),
    firstName: c.firstName,
    kind,
    reference: b.reference,
    arrival: dateLong(b.arrivalDate),
    owed: money(owedPence),
    link,
    holdEnds: kind === "deposit" && b.holdExpiresAt ? londonDateTime(b.holdExpiresAt) : null,
    balanceDue: b.balanceDueOn ? dateLong(b.balanceDueOn) : null,
    reminder: options.reminder,
  });
  const outcome = await deliver(db, bookingId, options.template ?? `${kind}_request`, { to: c.email, ...mail }, actor);
  return { ...outcome, link, owedPence };
}

export async function sendPaymentReceipt(db: Database, bookingId: string, amountPence: number, actor: Actor): Promise<EmailOutcome> {
  const { booking: b, customer: c } = await loadBooking(db, bookingId);
  const { paidPence } = await paymentTotals(db, bookingId);
  const mail = paymentReceiptEmail({
    firstName: c.firstName,
    reference: b.reference,
    amount: money(amountPence),
    confirmed: b.status === "confirmed" || b.status === "paid_in_full",
    paidInFull: b.status === "paid_in_full",
    outstanding: money(Math.max(0, b.quotedTotalPence - paidPence)),
    balanceDue: b.balanceDueOn ? dateLong(b.balanceDueOn) : null,
  });
  return deliver(db, bookingId, "payment_receipt", { to: c.email, ...mail }, actor);
}

export async function sendBookingConfirmation(db: Database, bookingId: string, actor: Actor): Promise<EmailOutcome> {
  const { booking: b, customer: c } = await loadBooking(db, bookingId);
  const passengers = await db
    .select()
    .from(schema.passengers)
    .where(eq(schema.passengers.bookingId, bookingId))
    .orderBy(asc(schema.passengers.position));
  const { paidPence } = await paymentTotals(db, bookingId);
  const mail = bookingConfirmationEmail({
    firstName: c.firstName,
    reference: b.reference,
    arrival: dateLong(b.arrivalDate),
    departure: dateLong(departureDate(b.arrivalDate)),
    packageLabel: PACKAGE_LABELS[b.packageType],
    lake: BOOKING_TYPE_LABELS[b.bookingType],
    party: passengers.map(
      (p) => `${p.fullName ?? "Name to be confirmed"}${p.isLead ? " (lead)" : ""}${p.role === "non_angler" ? " — non-angler" : ""}`,
    ),
    total: money(b.quotedTotalPence),
    paid: money(paidPence),
    outstanding: money(Math.max(0, b.quotedTotalPence - paidPence)),
    balanceDue: b.balanceDueOn ? dateLong(b.balanceDueOn) : null,
  });
  // Attach the PDF confirmation (best effort: the email still goes without it).
  let attachments: Array<{ filename: string; content: Uint8Array }> | undefined;
  try {
    const { loadDocumentData } = await import("@/lib/documents/service");
    const { renderBookingPdf } = await import("@/lib/documents/pdf");
    const data = await loadDocumentData(db, bookingId);
    if (data) attachments = [{ filename: `les-quis-booking-${b.reference}.pdf`, content: await renderBookingPdf(data, "confirmation") }];
  } catch (e) {
    console.error("[email] confirmation PDF failed", e);
  }
  return deliver(db, bookingId, "booking_confirmation", { to: c.email, ...mail, attachments }, actor);
}
