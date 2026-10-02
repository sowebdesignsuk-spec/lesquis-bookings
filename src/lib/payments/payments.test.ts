import { eq } from "drizzle-orm";
import type { Pool } from "pg";
import Stripe from "stripe";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { type Database, schema } from "@/db";
import { cancelBooking, createBooking, recordOfflinePayment } from "@/lib/bookings/service";
import { daysUntil, expireHolds, reminderDue } from "@/lib/jobs/daily";
import { contact, freshDatabase, party, seedSeason, TEST_DATABASE_URL } from "@/test/db";
import { createPaymentRequest, handleStripeEvent, loadPaymentRequest, refundPayment, startCheckout } from "./service";

describe("reminder schedule", () => {
  it("fires 14 and 3 days before the balance is due, and not otherwise", () => {
    expect(daysUntil("2027-03-06", "2027-03-20")).toBe(14);
    expect(reminderDue("2027-03-06", "2027-03-20")).toBe(14);
    expect(reminderDue("2027-03-17", "2027-03-20")).toBe(3);
    expect(reminderDue("2027-03-10", "2027-03-20")).toBeNull();
    expect(reminderDue("2027-03-10", null)).toBeNull();
  });
});

const run = TEST_DATABASE_URL ? describe : describe.skip;
const WEEK = "2027-05-15";

/** A Stripe event as Stripe would send it for a paid Checkout Session. */
function paidEvent(id: string, session: { id: string; amount: number; bookingId: string; requestId?: string; kind?: string }) {
  return {
    id,
    object: "event",
    type: "checkout.session.completed",
    data: {
      object: {
        id: session.id,
        object: "checkout.session",
        payment_status: "paid",
        amount_total: session.amount,
        payment_intent: `pi_${session.id}`,
        created: Math.floor(Date.now() / 1000),
        metadata: { bookingId: session.bookingId, requestId: session.requestId ?? "", kind: session.kind ?? "deposit" },
      },
    },
  } as unknown as Stripe.Event;
}

run("card payments (real Postgres)", () => {
  let db: Database;
  let pool: Pool;
  let actor: { id: string; label: string };
  let admin: { id: string; label: string };

  beforeEach(async () => {
    if (pool) await pool.end();
    ({ db, pool } = await freshDatabase());
    ({ actor } = await seedSeason(db));
    const [a] = await db.insert(schema.users).values({ email: "admin@example.com", role: "admin" }).returning();
    admin = { id: a.id, label: a.email };
  });
  afterAll(async () => pool?.end());

  const book = (anglers = 2, now?: Date) =>
    createBooking(db, { arrivalDate: WEEK, bookingType: "draw", contact: contact(), party: party(anglers) }, actor, now);
  const status = async (id: string) => (await db.select().from(schema.bookings).where(eq(schema.bookings.id, id)))[0].status;

  it("creates a deposit link for the amount owed; a new link replaces the old one", async () => {
    const { id } = await book(2);
    const first = await createPaymentRequest(db, id, "deposit", actor);
    expect(first.owedPence).toBe(50_000);
    expect(first.token.length).toBeGreaterThan(30);
    const second = await createPaymentRequest(db, id, "deposit", actor);
    expect((await loadPaymentRequest(db, first.token))?.state).toBe("closed");
    expect((await loadPaymentRequest(db, second.token))?.state).toBe("payable");
    expect(await loadPaymentRequest(db, "not-a-real-token-at-all-xxxxxxxx")).toBeNull();
  });

  it("opens Stripe Checkout in GBP for exactly what's owed, tagged with the booking", async () => {
    const { id, reference } = await book(3);
    await recordOfflinePayment(db, id, { kind: "deposit", method: "bank_transfer", amountPence: 20_000, paidOn: "2027-01-11" }, actor);
    const { token } = await createPaymentRequest(db, id, "deposit", actor);
    const create = vi.fn<(p: Stripe.Checkout.SessionCreateParams) => Promise<{ id: string; url: string }>>(async () => ({
      id: "cs_test_1",
      url: "https://checkout.stripe.com/c/cs_test_1",
    }));
    const url = await startCheckout(db, { checkout: { sessions: { create } } }, token, "https://app.example");
    expect(url).toBe("https://checkout.stripe.com/c/cs_test_1");
    const params = create.mock.calls[0][0];
    expect(params.line_items?.[0].price_data?.currency).toBe("gbp");
    expect(params.line_items?.[0].price_data?.unit_amount).toBe(3 * 25_000 - 20_000);
    expect(params.metadata).toMatchObject({ bookingId: id, kind: "deposit", reference });
    expect(params.success_url).toContain(`/pay/${token}`);
  });

  it("a paid checkout confirms the booking exactly once, however often Stripe retries", async () => {
    const { id } = await book(2);
    const { requestId } = await createPaymentRequest(db, id, "deposit", actor);
    const ev = paidEvent("evt_1", { id: "cs_1", amount: 50_000, bookingId: id, requestId });
    expect((await handleStripeEvent(db, ev)).handled).toBe("payment");
    expect((await handleStripeEvent(db, ev)).handled).toBe("duplicate");
    // A different event for the same session (e.g. async_payment_succeeded) is also ignored
    expect((await handleStripeEvent(db, { ...ev, id: "evt_2" } as Stripe.Event)).handled).toBe("duplicate");
    expect(await status(id)).toBe("confirmed");
    const pays = await db.select().from(schema.payments).where(eq(schema.payments.bookingId, id));
    expect(pays).toHaveLength(1);
    expect(pays[0]).toMatchObject({ method: "stripe", amountPence: 50_000, stripePaymentIntentId: "pi_cs_1" });
    const [req] = await db.select().from(schema.paymentRequests).where(eq(schema.paymentRequests.id, requestId));
    expect(req.status).toBe("paid");
  });

  it("paying the full balance by card marks the booking paid in full", async () => {
    const { id } = await book(2);
    const { requestId } = await createPaymentRequest(db, id, "balance", actor);
    await handleStripeEvent(db, paidEvent("evt_b", { id: "cs_b", amount: 189_000, bookingId: id, requestId, kind: "balance" }));
    expect(await status(id)).toBe("paid_in_full");
  });

  it("a card payment on a cancelled booking is recorded and flagged, never lost", async () => {
    const { id } = await book(2);
    await cancelBooking(db, id, "Changed plans", actor);
    const out = await handleStripeEvent(db, paidEvent("evt_c", { id: "cs_c", amount: 50_000, bookingId: id }));
    expect(out.handled).toBe("payment");
    expect(await status(id)).toBe("cancelled");
    const [p] = await db.select().from(schema.payments).where(eq(schema.payments.bookingId, id));
    expect(p.needsReview).toBe(true);
  });

  it("refunds: never more than was paid, and the booking status follows the money", async () => {
    const { id } = await book(2);
    await recordOfflinePayment(db, id, { kind: "balance", method: "bank_transfer", amountPence: 189_000, paidOn: "2027-01-11" }, actor);
    expect(await status(id)).toBe("paid_in_full");
    const [p] = await db.select().from(schema.payments).where(eq(schema.payments.bookingId, id));
    await expect(refundPayment(db, null, p.id, 200_000, "Too much", admin)).rejects.toThrow(/up to £1890/);
    await refundPayment(db, null, p.id, 50_000, "Goodwill", admin);
    expect(await status(id)).toBe("confirmed");
    await expect(refundPayment(db, null, p.id, 150_000, "Again", admin)).rejects.toThrow(/up to £1390/);
  });

  it("card refunds go through Stripe for the right payment", async () => {
    const { id } = await book(2);
    await handleStripeEvent(db, paidEvent("evt_r", { id: "cs_r", amount: 50_000, bookingId: id }));
    const [p] = await db.select().from(schema.payments).where(eq(schema.payments.bookingId, id));
    const create = vi.fn(async () => ({ id: "re_1", status: "succeeded" }));
    await refundPayment(db, { refunds: { create } }, p.id, 10_000, "Partial", admin);
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ payment_intent: "pi_cs_r", amount: 10_000 }));
    await expect(refundPayment(db, null, p.id, 10_000, "No stripe", admin)).rejects.toThrow(/Stripe isn't connected/);
  });

  it("the daily job marks lapsed holds as expired", async () => {
    const t0 = new Date("2027-01-10T10:00:00Z");
    const { id } = await book(2, t0);
    expect(await expireHolds(db, new Date("2027-01-11T10:00:00Z"))).toBe(0);
    expect(await expireHolds(db, new Date("2027-01-13T10:00:00Z"))).toBe(1);
    expect(await status(id)).toBe("expired");
    expect(await expireHolds(db, new Date("2027-01-13T10:00:00Z"))).toBe(0);
  });
});

run("Stripe webhook endpoint (signature + database)", () => {
  let pool: Pool;
  let db: Database;
  const SECRET = "whsec_test_secret_for_lesquis";

  beforeAll(async () => {
    process.env.DATABASE_URL = TEST_DATABASE_URL;
    process.env.STRIPE_SECRET_KEY = "sk_test_dummy";
    process.env.STRIPE_WEBHOOK_SECRET = SECRET;
    ({ db, pool } = await freshDatabase());
  });
  afterAll(async () => pool?.end());

  it("rejects unsigned or tampered requests and accepts genuine ones", async () => {
    const { actor } = await seedSeason(db);
    const { id } = await createBooking(db, { arrivalDate: WEEK, bookingType: "draw", contact: contact(), party: party(2) }, actor);
    const { POST } = await import("@/app/api/stripe/webhook/route");
    const payload = JSON.stringify(paidEvent("evt_w", { id: "cs_w", amount: 50_000, bookingId: id }));
    const stripe = new Stripe("sk_test_dummy");
    const header = stripe.webhooks.generateTestHeaderString({ payload, secret: SECRET });

    const noSig = await POST(new Request("http://x/api/stripe/webhook", { method: "POST", body: payload }));
    expect(noSig.status).toBe(400);
    const tampered = await POST(
      new Request("http://x/api/stripe/webhook", {
        method: "POST",
        body: payload.replace("50000", "1"),
        headers: { "stripe-signature": header },
      }),
    );
    expect(tampered.status).toBe(400);
    const ok = await POST(new Request("http://x/api/stripe/webhook", { method: "POST", body: payload, headers: { "stripe-signature": header } }));
    expect(ok.status).toBe(200);
    expect(await ok.json()).toMatchObject({ received: true, outcome: "payment" });
    const [b] = await db.select().from(schema.bookings).where(eq(schema.bookings.id, id));
    expect(b.status).toBe("confirmed");
  });
});
