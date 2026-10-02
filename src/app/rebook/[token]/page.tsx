import type { Metadata } from "next";
import { db } from "@/db";
import { BOOKING_TYPE_LABELS, dateLong, money, plural } from "@/lib/format";
import { departureDate, PACKAGE_LABELS } from "@/lib/pricing/season";
import { loadRebookOffer } from "@/lib/rebook/service";
import { RebookForm } from "./rebook-form";

export const metadata: Metadata = { title: "Same week next year? · Les Quis", robots: { index: false, follow: false } };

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

/** Returning customer: ask for the same week next year in one click (from the post-trip email). */
export default async function RebookPage({ params, searchParams }: PageProps<"/rebook/[token]">) {
  const { token } = await params;
  const { sent } = await searchParams;
  const data = await loadRebookOffer(db(), token);

  if (!data)
    return (
      <Shell>
        <h1 className="text-xl">This link isn&apos;t valid</h1>
        <p className="mt-2 text-sm text-muted">Please check you copied the whole link from your email, or give us a call.</p>
      </Shell>
    );

  if (data.used || sent)
    return (
      <Shell>
        <h1 className="text-xl">Thanks, {data.firstName}, we&apos;ve got your request</h1>
        <p className="mt-2 text-sm">
          We&apos;ll be in touch within 24 hours about the week arriving <strong>{dateLong(data.arrivalDate)}</strong>. Nothing to pay
          until we&apos;ve confirmed the details with you.
        </p>
      </Shell>
    );

  const status =
    data.bookable === true
      ? { tone: "bg-brand/10 text-brand", text: "Bookable for your party" }
      : data.bookable === false
        ? { tone: "bg-accent/10 text-accent", text: "Currently full for your party" }
        : { tone: "bg-canvas text-muted", text: "Next year's dates open soon" };

  return (
    <Shell>
      <p className="text-sm font-semibold text-accent">Welcome back, {data.firstName}</p>
      <h1 className="mt-1 text-2xl">Same week next year?</h1>
      <div className="mt-4 rounded-xl bg-canvas p-4">
        <p className="text-lg font-extrabold">
          {dateLong(data.arrivalDate)} – {dateLong(departureDate(data.arrivalDate))}
        </p>
        <p className="mt-1 text-sm text-muted">
          {BOOKING_TYPE_LABELS[data.bookingType]}
          {data.packageType ? ` · ${PACKAGE_LABELS[data.packageType]}` : ""}
        </p>
        <p className={`mt-3 inline-block rounded-full px-3 py-1 text-xs font-bold ${status.tone}`}>{status.text}</p>
        {data.bookable && data.estimatePence ? (
          <p className="mt-2 text-sm">
            Estimated total for {plural(data.party.anglers, "angler")}
            {data.party.nonAnglers ? ` and ${plural(data.party.nonAnglers, "non-angler")}` : ""}: <strong>{money(data.estimatePence)}</strong>
          </p>
        ) : null}
      </div>
      <p className="mt-4 text-sm">
        {data.bookable === false
          ? "Ask anyway and we'll put you first on the list if space opens up, or suggest the nearest free week."
          : data.bookable === null
            ? "We'll note your request now and confirm as soon as next season's weeks are open."
            : "Ask now and we'll be in touch to confirm the details and hold your places."}
      </p>
      <RebookForm
        token={token}
        anglers={data.party.anglers}
        nonAnglers={data.party.nonAnglers}
        label={data.bookable === false ? "Put me on the waitlist" : "Yes, rebook this week"}
      />
    </Shell>
  );
}
