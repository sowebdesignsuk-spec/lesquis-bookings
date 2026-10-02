/**
 * Card payments.
 *
 * Staff create a payment request for a booking (deposit or balance). The customer gets a
 * link …/pay/<token>. Each time they click "Pay", a fresh Stripe Checkout Session is
 * created for the amount owed at that moment. Stripe tells us about the payment via a
 * signed webhook; we record it exactly once and the booking moves on automatically.
 */
import { and, asc, eq, isNotNull } from "drizzle-orm";
import type Stripe from "stripe";
import { type Database, schema } from "@/db";
import { generateToken, hashToken } from "@/lib/auth/tokens";
import {
  type Actor,
  BookingError,
  extendHold,
  getBookingForUpdate,
  paymentTotals,
  type PaymentRecordResult,
  recordOfflinePayment,
  recordPaymentInTx,
} from "@/lib/bookings/service";
import { cardAllowed, type CardMode, type PayChoice } from "./settings";
import { effectiveStatus } from "@/lib/capacity/status";

export type RequestKind = "deposit" | "balance";

export function owedFor(kind: RequestKind, booking: { depositDuePence: number; quotedTotalPence: number }, paidPence: number) {
  const target = kind === "deposit" ? booking.depositDuePence : booking.quotedTotalPence;
  return Math.max(0, target - paidPence);
}

/** Create a payment link for a booking. Returns the raw token (only ever shown once, in the link). */
export async function createPaymentRequest(db: Database, bookingId: string, kind: RequestKind, actor: Actor) {
  const [b] = await db.select().from(schema.bookings).where(eq(schema.bookings.id, bookingId));
  if (!b) throw new BookingError("Booking not found.");
  const status = effectiveStatus(b, new Date());
  if (status === "cancelled") throw new BookingError("This booking is cancelled.");
  if (status === "expired") throw new BookingError("The hold has expired. Reinstate it before asking for payment.");
  const { paidPence } = await paymentTotals(db, bookingId);
  const owed = owedFor(kind, b, paidPence);
  if (owed <= 0) throw new BookingError(kind === "deposit" ? "The deposit has already been paid." : "Nothing is outstanding.");

  // One open link per booking and kind: cancel any older ones.
  await db
    .update(schema.paymentRequests)
    .set({ status: "cancelled" })
    .where(
      and(
        eq(schema.paymentRequests.bookingId, bookingId),
        eq(schema.paymentRequests.kind, kind),
        eq(schema.paymentRequests.status, "open"),
      ),
    );
  const token = generateToken();
  const [req] = await db
    .insert(schema.paymentRequests)
    .values({ bookingId, kind, tokenHash: hashToken(token), createdByUserId: actor.id })
    .returning();
  await db.insert(schema.activity).values({
    action: "payment.link_created",
    bookingId,
    details: { kind, owedPence: owed },
    actorUserId: actor.id,
    actorLabel: actor.label,
  });
  return { token, requestId: req.id, owedPence: owed };
}

export interface PayPageData {
  state: "payable" | "paid" | "closed";
  requestId: string;
  kind: RequestKind;
  /** Owed for this link's purpose (deposit link → deposit; balance link → everything). */
  owedPence: number;
  /** Deposit still owed (0 once paid). */
  depositOwedPence: number;
  /** Everything still owed. */
  fullOwedPence: number;
  /** Amounts the customer can choose to pay with this link. */
  choices: Array<{ choice: PayChoice; amountPence: number }>;
  transferReportedAt: Date | null;
  transferReportedPence: number | null;
  reference: string;
  arrivalDate: string;
  firstName: string;
  email: string;
  bookingId: string;
}

/** What the customer sees on the pay page. Only minimal booking details are exposed. */
export async function loadPaymentRequest(db: Database, token: string, now: Date = new Date()): Promise<PayPageData | null> {
  if (!token || token.length < 20) return null;
  const [row] = await db
    .select({ req: schema.paymentRequests, booking: schema.bookings, customer: schema.customers })
    .from(schema.paymentRequests)
    .innerJoin(schema.bookings, eq(schema.paymentRequests.bookingId, schema.bookings.id))
    .innerJoin(schema.customers, eq(schema.bookings.customerId, schema.customers.id))
    .where(eq(schema.paymentRequests.tokenHash, hashToken(token)));
  if (!row) return null;
  const kind = row.req.kind as RequestKind;
  const { paidPence } = await paymentTotals(db, row.booking.id);
  const owed = owedFor(kind, row.booking, paidPence);
  const depositOwed = owedFor("deposit", row.booking, paidPence);
  const fullOwed = owedFor("balance", row.booking, paidPence);
  const status = effectiveStatus(row.booking, now);
  let state: PayPageData["state"] = "payable";
  if (owed <= 0 || row.req.status === "paid") state = "paid";
  else if (row.req.status === "cancelled" || status === "cancelled" || status === "expired") state = "closed";

  const choices: PayPageData["choices"] = [];
  if (kind === "deposit" && depositOwed > 0) choices.push({ choice: "deposit", amountPence: depositOwed });
  if (fullOwed > 0 && fullOwed !== depositOwed) choices.push({ choice: "full", amountPence: fullOwed });
  if (!choices.length && fullOwed > 0) choices.push({ choice: "full", amountPence: fullOwed });

  return {
    state,
    requestId: row.req.id,
    kind,
    owedPence: owed,
    depositOwedPence: depositOwed,
    fullOwedPence: fullOwed,
    choices,
    transferReportedAt: row.req.transferReportedAt,
    transferReportedPence: row.req.transferReportedPence,
    reference: row.booking.reference,
    arrivalDate: row.booking.arrivalDate,
    firstName: row.customer.firstName,
    email: row.customer.email,
    bookingId: row.booking.id,
  };
}

function amountFor(data: PayPageData, choice: PayChoice): number {
  const c = data.choices.find((x) => x.choice === choice);
  if (!c) throw new BookingError("That payment option isn't available on this link.");
  return c.amountPence;
}

/** Minimal Stripe surface we use — lets tests pass a fake. */
export interface CheckoutCreator {
  checkout: { sessions: { create(params: Stripe.Checkout.SessionCreateParams): Promise<{ id: string; url: string | null }> } };
}

export async function startCheckout(
  db: Database,
  stripe: CheckoutCreator,
  token: string,
  baseUrl: string,
  choice: PayChoice = "deposit",
  cardMode: CardMode = "all",
  now: Date = new Date(),
): Promise<string> {
  const data = await loadPaymentRequest(db, token, now);
  if (!data) throw new BookingError("This payment link isn't valid.");
  if (data.state === "paid") throw new BookingError("This has already been paid. Thank you!");
  if (data.state === "closed") throw new BookingError("This payment link is no longer active. Please contact Les Quis.");
  if (!data.choices.some((c) => c.choice === choice)) choice = data.choices[0]?.choice ?? "full";
  if (!cardAllowed(cardMode, choice, true))
    throw new BookingError("Card payment isn't available for this amount. Please pay by bank transfer.");
  const amount = amountFor(data, choice);
  const kind: RequestKind = choice === "deposit" ? "deposit" : "balance";

  const label = choice === "deposit" ? "Deposit" : data.depositOwedPence > 0 ? "Full payment" : "Balance";
  const session = await stripe.checkout.sessions
    .create({
      mode: "payment",
      customer_email: data.email,
      client_reference_id: data.bookingId,
      line_items: [
        {
          quantity: 1,
          price_data: {
            currency: "gbp",
            unit_amount: amount,
            product_data: {
              name: `${label} — Les Quis fishing holiday ${data.reference}`,
              description: `Arriving Saturday ${data.arrivalDate}`,
            },
          },
        },
      ],
      metadata: { bookingId: data.bookingId, requestId: data.requestId, kind, reference: data.reference },
      payment_intent_data: {
        description: `${label} for Les Quis booking ${data.reference}`,
        metadata: { bookingId: data.bookingId, requestId: data.requestId, kind, reference: data.reference },
      },
      expires_at: Math.floor(now.getTime() / 1000) + 60 * 60, // 1 hour to complete checkout
      success_url: `${baseUrl}/pay/${encodeURIComponent(token)}?done=1`,
      cancel_url: `${baseUrl}/pay/${encodeURIComponent(token)}`,
    })
    .catch((e: Error) => {
      console.error("[stripe] checkout create failed", e.message);
      throw new BookingError("We couldn't open the secure payment page just now. Please try again in a few minutes, or call us.");
    });
  await db
    .update(schema.paymentRequests)
    .set({ lastCheckoutSessionId: session.id })
    .where(eq(schema.paymentRequests.id, data.requestId));
  if (!session.url) throw new BookingError("Stripe didn't return a checkout page. Please try again.");
  return session.url;
}

/* ---------- Bank transfers ---------- */

/** Hours a provisional hold is extended when the customer says they've sent a transfer. */
export const TRANSFER_HOLD_EXTENSION_HOURS = 48;

/**
 * The customer says they've sent a bank transfer. We note the amount, extend a provisional
 * hold once (so the places aren't lost while the money clears) and flag it for staff to check.
 */
export async function reportBankTransfer(db: Database, token: string, choice: PayChoice, now: Date = new Date()) {
  const data = await loadPaymentRequest(db, token, now);
  if (!data) throw new BookingError("This payment link isn't valid.");
  if (data.state === "paid") throw new BookingError("This has already been paid. Thank you!");
  if (data.state === "closed") throw new BookingError("This payment link is no longer active. Please contact Les Quis.");
  const amount = amountFor(data, choice);
  const firstReport = !data.transferReportedAt;
  const actor: Actor = { id: null, label: `customer: ${data.email}` };

  await db
    .update(schema.paymentRequests)
    .set({ transferReportedAt: now, transferReportedPence: amount })
    .where(eq(schema.paymentRequests.id, data.requestId));
  await db.insert(schema.activity).values({
    action: "payment.transfer_reported",
    bookingId: data.bookingId,
    details: { amountPence: amount, choice },
    actorLabel: actor.label,
  });

  let holdExtendedTo: Date | null = null;
  if (firstReport) {
    const [b] = await db.select().from(schema.bookings).where(eq(schema.bookings.id, data.bookingId));
    if (b.status === "provisional") {
      try {
        holdExtendedTo = await extendHold(db, data.bookingId, TRANSFER_HOLD_EXTENSION_HOURS, actor, now);
      } catch (e) {
        console.warn("[transfer] hold not extended", (e as Error).message);
      }
    }
  }
  return { amountPence: amount, holdExtendedTo };
}

/** Bank transfers customers say they've sent, waiting for staff to check the bank. */
export async function transfersToCheck(db: Database) {
  return db
    .select({ request: schema.paymentRequests, booking: schema.bookings, customer: schema.customers })
    .from(schema.paymentRequests)
    .innerJoin(schema.bookings, eq(schema.paymentRequests.bookingId, schema.bookings.id))
    .innerJoin(schema.customers, eq(schema.bookings.customerId, schema.customers.id))
    .where(and(eq(schema.paymentRequests.status, "open"), isNotNull(schema.paymentRequests.transferReportedAt)))
    .orderBy(asc(schema.paymentRequests.transferReportedAt));
}

/** Staff have seen the money arrive: record it, update the booking and close the check. */
export async function confirmBankTransfer(
  db: Database,
  requestId: string,
  amountPence: number,
  paidOn: string,
  actor: Actor,
  now: Date = new Date(),
) {
  const [req] = await db.select().from(schema.paymentRequests).where(eq(schema.paymentRequests.id, requestId));
  if (!req) throw new BookingError("That transfer couldn't be found.");
  const [b] = await db.select().from(schema.bookings).where(eq(schema.bookings.id, req.bookingId));
  const { paidPence } = await paymentTotals(db, req.bookingId);
  const kind = paidPence + amountPence >= b.quotedTotalPence || paidPence >= b.depositDuePence ? "balance" : "deposit";
  const result = await recordOfflinePayment(
    db,
    req.bookingId,
    { kind, method: "bank_transfer", amountPence, reference: `Bank transfer — ref ${b.reference}`, paidOn },
    actor,
    now,
  );
  const { paidPence: after } = await paymentTotals(db, req.bookingId);
  const [fresh] = await db.select().from(schema.bookings).where(eq(schema.bookings.id, req.bookingId));
  await db
    .update(schema.paymentRequests)
    .set({
      transferReportedAt: null,
      transferReportedPence: null,
      ...(owedFor(req.kind as RequestKind, fresh, after) <= 0 ? { status: "paid" as const } : {}),
    })
    .where(eq(schema.paymentRequests.id, requestId));
  return { bookingId: req.bookingId, ...result };
}

/** Staff couldn't find the transfer: clear the flag (the customer can report it again). */
export async function dismissBankTransfer(db: Database, requestId: string, actor: Actor) {
  const [req] = await db
    .update(schema.paymentRequests)
    .set({ transferReportedAt: null, transferReportedPence: null })
    .where(eq(schema.paymentRequests.id, requestId))
    .returning();
  if (!req) throw new BookingError("That transfer couldn't be found.");
  await db.insert(schema.activity).values({
    action: "payment.transfer_not_received",
    bookingId: req.bookingId,
    actorUserId: actor.id,
    actorLabel: actor.label,
  });
  return req.bookingId;
}

/* ---------- Webhook ---------- */

export type WebhookOutcome =
  | { handled: "duplicate" }
  | { handled: "ignored"; type: string }
  | { handled: "payment"; bookingId: string; result: PaymentRecordResult; amountPence: number };

const STRIPE_ACTOR: Actor = { id: null, label: "stripe" };

/**
 * Process one verified Stripe event exactly once (the event id is stored in the same
 * transaction as the payment, so a retried delivery can never record money twice).
 */
export async function handleStripeEvent(db: Database, event: Stripe.Event, now: Date = new Date()): Promise<WebhookOutcome> {
  const relevant = event.type === "checkout.session.completed" || event.type === "checkout.session.async_payment_succeeded";

  return db.transaction(async (tx) => {
    const inserted = await tx
      .insert(schema.stripeEvents)
      .values({ id: event.id, type: event.type })
      .onConflictDoNothing()
      .returning({ id: schema.stripeEvents.id });
    if (!inserted[0]) return { handled: "duplicate" } as const;
    if (!relevant) return { handled: "ignored", type: event.type } as const;

    const session = event.data.object as Stripe.Checkout.Session;
    if (session.payment_status !== "paid") return { handled: "ignored", type: `${event.type}:${session.payment_status}` } as const;
    const bookingId = session.metadata?.bookingId;
    const kind = session.metadata?.kind === "balance" ? "balance" : "deposit";
    if (!bookingId || !session.amount_total) return { handled: "ignored", type: `${event.type}:no-booking` } as const;

    // Same Checkout Session already recorded (e.g. completed + async_succeeded)?
    const [existing] = await tx
      .select({ id: schema.payments.id })
      .from(schema.payments)
      .where(eq(schema.payments.stripeCheckoutSessionId, session.id));
    if (existing) return { handled: "duplicate" } as const;

    await getBookingForUpdate(tx, bookingId);
    const paymentIntent = typeof session.payment_intent === "string" ? session.payment_intent : (session.payment_intent?.id ?? null);
    const result = await recordPaymentInTx(
      tx,
      bookingId,
      {
        kind,
        method: "stripe",
        amountPence: session.amount_total,
        reference: paymentIntent,
        paidAt: new Date((session.created ?? Math.floor(now.getTime() / 1000)) * 1000),
        stripeCheckoutSessionId: session.id,
        stripePaymentIntentId: paymentIntent,
      },
      STRIPE_ACTOR,
      now,
    );

    // Close the link once nothing more is owed for its purpose.
    const requestId = session.metadata?.requestId;
    if (requestId) {
      const [b] = await tx.select().from(schema.bookings).where(eq(schema.bookings.id, bookingId));
      const { paidPence } = await paymentTotals(tx, bookingId);
      if (owedFor(kind, b, paidPence) <= 0)
        await tx.update(schema.paymentRequests).set({ status: "paid" }).where(eq(schema.paymentRequests.id, requestId));
    }
    return { handled: "payment", bookingId, result, amountPence: session.amount_total } as const;
  });
}

/* ---------- Refunds ---------- */

export interface RefundCreator {
  refunds: { create(params: Stripe.RefundCreateParams): Promise<{ id: string; status: string | null }> };
}

/**
 * Refund (part of) a payment. Card payments are refunded through Stripe; bank/cash refunds
 * are recorded after staff have sent the money back themselves.
 */
export async function refundPayment(
  db: Database,
  stripe: RefundCreator | null,
  paymentId: string,
  amountPence: number,
  reason: string,
  actor: Actor,
  now: Date = new Date(),
) {
  if (!reason.trim()) throw new BookingError("Please give a reason for the refund.");
  const [p] = await db.select().from(schema.payments).where(eq(schema.payments.id, paymentId));
  if (!p || p.kind === "refund" || p.status !== "succeeded") throw new BookingError("That payment can't be refunded.");
  const refunds = await db.select().from(schema.payments).where(eq(schema.payments.refundOfPaymentId, paymentId));
  const alreadyRefunded = refunds.reduce((s, r) => s + r.amountPence, 0);
  if (!Number.isInteger(amountPence) || amountPence <= 0 || amountPence > p.amountPence - alreadyRefunded)
    throw new BookingError(`You can refund up to £${((p.amountPence - alreadyRefunded) / 100).toFixed(2)} of this payment.`);

  let reference = `Refund: ${reason.trim()}`;
  if (p.method === "stripe") {
    if (!stripe) throw new BookingError("Stripe isn't connected, so card refunds can't be made from here.");
    if (!p.stripePaymentIntentId) throw new BookingError("This card payment has no Stripe reference.");
    let refund;
    try {
      refund = await stripe.refunds.create({
        payment_intent: p.stripePaymentIntentId,
        amount: amountPence,
        metadata: { bookingId: p.bookingId, paymentId: p.id },
      });
    } catch (e) {
      throw new BookingError(`Stripe couldn't make the refund, so nothing was changed. ${(e as Error).message ?? ""}`.trim());
    }
    reference = `${refund.id} — ${reason.trim()}`;
  }

  return db.transaction(async (tx) => {
    const r = await recordPaymentInTx(
      tx,
      p.bookingId,
      { kind: "refund", method: p.method, amountPence, reference, paidAt: now, refundOfPaymentId: p.id },
      actor,
      now,
    );
    return { bookingId: p.bookingId, ...r };
  });
}
