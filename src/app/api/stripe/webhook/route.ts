import { db } from "@/db";
import { sendPaymentReceipt } from "@/lib/email/booking-emails";
import { later } from "@/lib/later";
import { handleStripeEvent } from "@/lib/payments/service";
import { trackBookingConfirmedEverywhere } from "@/lib/tracking";
import { getStripe } from "@/lib/payments/stripe";

/**
 * Stripe webhook. Configure in Stripe → Developers → Webhooks:
 *   URL:    https://<app>/api/stripe/webhook
 *   Events: checkout.session.completed, checkout.session.async_payment_succeeded
 * and set STRIPE_WEBHOOK_SECRET (whsec_…) in Vercel.
 */
export async function POST(req: Request) {
  const stripe = getStripe();
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!stripe || !secret) return new Response("Stripe is not configured", { status: 503 });

  const signature = req.headers.get("stripe-signature");
  if (!signature) return new Response("Missing signature", { status: 400 });
  const payload = await req.text(); // raw body — required for signature verification

  let event;
  try {
    event = await stripe.webhooks.constructEventAsync(payload, signature, secret);
  } catch {
    return new Response("Invalid signature", { status: 400 });
  }

  try {
    const outcome = await handleStripeEvent(db(), event);
    if (outcome.handled === "payment") {
      // Receipt email is best effort: the payment is already safely recorded.
      await sendPaymentReceipt(db(), outcome.bookingId, outcome.amountPence, { id: null, label: "stripe" }).catch((e) =>
        console.error("[stripe] receipt email failed", e),
      );
      const bookingId = outcome.bookingId;
      later(() => trackBookingConfirmedEverywhere(db(), bookingId));
    }
    return Response.json({ received: true, outcome: outcome.handled });
  } catch (e) {
    console.error("[stripe] webhook processing failed", e);
    // 500 makes Stripe retry later; the event id is only stored when processing succeeds.
    return new Response("Processing failed", { status: 500 });
  }
}
