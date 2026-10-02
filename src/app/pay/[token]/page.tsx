import type { Metadata } from "next";
import { db } from "@/db";
import { dateLong, money } from "@/lib/format";
import { loadPaymentRequest } from "@/lib/payments/service";
import { getStripe, stripeMode } from "@/lib/payments/stripe";
import { departureDate } from "@/lib/pricing/season";
import { PayButton } from "./pay-button";

export const metadata: Metadata = { title: "Pay · Les Quis", robots: { index: false, follow: false } };

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <main className="flex flex-1 items-start justify-center px-4 py-10 sm:items-center">
      <div className="w-full max-w-md">
        <p className="mb-4 text-center font-[family-name:var(--font-display)] text-2xl font-extrabold">
          <span className="text-accent">Les</span>
          <span className="text-brand">Quis</span>
        </p>
        <div className="rounded-2xl border border-line bg-surface p-7 shadow-sm">{children}</div>
        <p className="mt-4 text-center text-xs text-muted">
          Questions? Call <a href="tel:+447711594854" className="font-semibold text-brand">+44 (0)7711 594854</a>
        </p>
      </div>
    </main>
  );
}

/** Customer-facing payment page reached from the emailed link. */
export default async function PayPage({ params, searchParams }: PageProps<"/pay/[token]">) {
  const { token } = await params;
  const { done } = await searchParams;
  const data = await loadPaymentRequest(db(), token);

  if (!data)
    return (
      <Shell>
        <h1 className="text-xl">This link isn&apos;t valid</h1>
        <p className="mt-2 text-sm text-muted">Please check you copied the whole link from your email, or give us a call.</p>
      </Shell>
    );

  const what = data.kind === "deposit" ? "deposit" : "balance";

  if (done || data.state === "paid")
    return (
      <Shell>
        <h1 className="text-xl">Thank you, {data.firstName}</h1>
        <p className="mt-2 text-sm">
          {data.state === "paid"
            ? `Your ${what} for booking ${data.reference} has been paid. A receipt is on its way to your email.`
            : `Your payment is being processed. You'll receive a receipt by email shortly for booking ${data.reference}.`}
        </p>
      </Shell>
    );

  if (data.state === "closed")
    return (
      <Shell>
        <h1 className="text-xl">This payment link has closed</h1>
        <p className="mt-2 text-sm text-muted">
          It may have been replaced by a newer link, or the hold on your booking has ended. Please contact us and we&apos;ll help
          straight away.
        </p>
      </Shell>
    );

  const stripeReady = !!getStripe();
  return (
    <Shell>
      <p className="text-sm text-muted">Booking {data.reference}</p>
      <h1 className="mt-1 text-2xl">
        Pay your {what}, {data.firstName}
      </h1>
      <dl className="mt-5 space-y-2 text-sm">
        <div className="flex justify-between gap-4">
          <dt className="text-muted">Your week</dt>
          <dd className="text-right font-semibold">
            {dateLong(data.arrivalDate)} – {dateLong(departureDate(data.arrivalDate))}
          </dd>
        </div>
        <div className="flex justify-between gap-4 border-t border-line pt-2">
          <dt className="text-muted">Amount due now</dt>
          <dd className="text-xl font-extrabold">{money(data.owedPence)}</dd>
        </div>
      </dl>
      <div className="mt-6">
        {stripeReady ? (
          <>
            <PayButton token={token} label={`Pay ${money(data.owedPence)} by card`} />
            <p className="mt-3 text-center text-xs text-muted">
              You&apos;ll be taken to Stripe&apos;s secure checkout. {stripeMode() === "test" && "(Test mode — no real money is taken.)"}
            </p>
          </>
        ) : (
          <p className="rounded-xl bg-canvas px-4 py-3 text-sm">
            Card payments aren&apos;t switched on yet. Please pay by bank transfer — call or email us for the details.
          </p>
        )}
      </div>
    </Shell>
  );
}
