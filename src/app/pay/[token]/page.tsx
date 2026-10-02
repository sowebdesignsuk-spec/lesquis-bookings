import type { Metadata } from "next";
import { db } from "@/db";
import { dateLong, dateTime, money } from "@/lib/format";
import { loadPaymentRequest } from "@/lib/payments/service";
import { cardAllowed, getPaymentSettings } from "@/lib/payments/settings";
import { getStripe, stripeMode } from "@/lib/payments/stripe";
import { departureDate } from "@/lib/pricing/season";
import { type PayOption, PayOptions } from "./pay-options";

export const metadata: Metadata = { title: "Pay · Les Quis", robots: { index: false, follow: false } };

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <main className="flex flex-1 items-start justify-center px-4 py-10">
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
  const { done, sent } = await searchParams;
  const data = await loadPaymentRequest(db(), token);

  if (!data)
    return (
      <Shell>
        <h1 className="text-xl">This link isn&apos;t valid</h1>
        <p className="mt-2 text-sm text-muted">Please check you copied the whole link from your email, or give us a call.</p>
      </Shell>
    );

  if (data.state === "paid" || done)
    return (
      <Shell>
        <h1 className="text-xl">Thank you, {data.firstName}</h1>
        <p className="mt-2 text-sm">
          {data.state === "paid"
            ? `Your payment for booking ${data.reference} has been received. A receipt is on its way to your email.`
            : `Your card payment is being processed. You'll receive a receipt by email shortly for booking ${data.reference}.`}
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

  const { bank, cardMode } = await getPaymentSettings(db());
  const stripeConnected = !!getStripe();

  if (sent || data.transferReportedAt)
    return (
      <Shell>
        <h1 className="text-xl">Thanks, {data.firstName} — we&apos;ll check for your transfer</h1>
        <p className="mt-2 text-sm">
          You told us you sent <strong>{money(data.transferReportedPence ?? 0)}</strong>
          {data.transferReportedAt && <> on {dateTime(data.transferReportedAt)}</>} with the reference{" "}
          <strong className="font-mono">{data.reference}</strong>. We&apos;ll email you as soon as it arrives in our account.
        </p>
        <p className="mt-3 rounded-xl bg-canvas px-4 py-3 text-sm">
          We&apos;ve extended the hold on your places while the payment clears, so there&apos;s nothing more you need to do.
        </p>
      </Shell>
    );

  const options: PayOption[] = data.choices.map((c) => ({
    ...c,
    label: c.choice === "deposit" ? "Pay the deposit" : data.depositOwedPence > 0 ? "Pay the full amount" : "Pay the balance",
    cardAllowed: cardAllowed(cardMode, c.choice, stripeConnected),
  }));

  return (
    <Shell>
      <p className="text-sm text-muted">Booking {data.reference}</p>
      <h1 className="mt-1 text-2xl">Pay for your holiday, {data.firstName}</h1>
      <p className="mt-2 text-sm text-muted">
        {dateLong(data.arrivalDate)} – {dateLong(departureDate(data.arrivalDate))}
      </p>
      <div className="mt-6">
        <PayOptions token={token} reference={data.reference} options={options} bank={bank} stripeTest={stripeMode() === "test"} />
      </div>
    </Shell>
  );
}
