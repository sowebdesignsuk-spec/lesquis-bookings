import Link from "@/components/link";
import { notFound } from "next/navigation";
import { db } from "@/db";
import { todayIso } from "@/lib/bookings/service";
import { BOOKING_TYPE_LABELS, dateLong, dateTime, money } from "@/lib/format";
import { payFromPortalAction, savePartyNamesAction, sendRequestAction } from "@/lib/portal/actions";
import { canEditNames, namesCloseOn, portalBooking, tripInfo } from "@/lib/portal/service";
import { requireCustomer } from "@/lib/portal/session";
import { departureDate, PACKAGE_LABELS } from "@/lib/pricing/season";
import { ActionForm } from "@/components/action-form";
import { BookingStatusBadge, Pill } from "@/components/badges";
import { Card, Input, Notice } from "@/components/ui";

const STATUS_EXPLAINED = {
  provisional: "We're holding places for you while you pay the deposit.",
  confirmed: "Your booking is confirmed.",
  paid_in_full: "Your holiday is paid in full. See you on the bank!",
  completed: "We hope you had a great trip.",
  cancelled: "This booking has been cancelled.",
  expired: "The hold on these places has ended. Please call us if you'd still like to come.",
} as const;

export default async function PortalBookingPage({ params }: PageProps<"/my/bookings/[id]">) {
  const customer = await requireCustomer();
  const { id } = await params;
  const data = await portalBooking(db(), customer.id, id);
  if (!data) notFound();
  const { booking: b, status, passengers, paidPence, requests } = data;
  const outstanding = Math.max(0, b.quotedTotalPence - paidPence);
  const depositOwed = Math.max(0, b.depositDuePence - paidPence);
  const today = todayIso();
  const editable = canEditNames({ arrivalDate: b.arrivalDate, status }, today);
  const live = !["cancelled", "expired", "completed"].includes(status);
  const info = await tripInfo(db(), b.packageType);
  const anglers = passengers.filter((p) => p.role === "angler");
  const nonAnglers = passengers.filter((p) => p.role === "non_angler");

  return (
    <>
      <Link href="/my" className="text-sm text-brand underline">
        All my bookings
      </Link>
      <div className="mt-3 flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-sm text-muted">Booking {b.reference}</p>
          <h1 className="text-3xl">{dateLong(b.arrivalDate)}</h1>
          <p className="text-muted">to {dateLong(departureDate(b.arrivalDate))}</p>
        </div>
        <BookingStatusBadge status={status} />
      </div>
      <p className="mt-3">{STATUS_EXPLAINED[status]}</p>
      {status !== "cancelled" && status !== "expired" && (
        <p className="mt-2 flex flex-wrap gap-3 text-sm">
          <a href={`/my/bookings/${b.id}/confirmation.pdf`} className="font-semibold text-brand underline">
            Download booking confirmation (PDF)
          </a>
          <a href={`/my/bookings/${b.id}/invoice.pdf`} className="font-semibold text-brand underline">
            Download invoice (PDF)
          </a>
        </p>
      )}

      <div className="mt-6 space-y-5">
        {/* Money */}
        <Card>
          <h2 className="text-lg">Your holiday</h2>
          <dl className="mt-3 grid grid-cols-2 gap-x-6 gap-y-3 text-sm sm:grid-cols-4">
            <div>
              <dt className="text-muted">Package</dt>
              <dd className="font-semibold">{PACKAGE_LABELS[b.packageType]}</dd>
            </div>
            <div>
              <dt className="text-muted">Lake</dt>
              <dd className="font-semibold">{BOOKING_TYPE_LABELS[b.bookingType]}</dd>
            </div>
            <div>
              <dt className="text-muted">Total</dt>
              <dd className="font-semibold">{money(b.quotedTotalPence)}</dd>
            </div>
            <div>
              <dt className="text-muted">Paid so far</dt>
              <dd className="font-semibold">{money(paidPence)}</dd>
            </div>
          </dl>
          {live && outstanding > 0 && (
            <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-canvas p-4">
              <p className="text-sm">
                {depositOwed > 0 ? (
                  <>
                    Deposit to pay: <strong>{money(depositOwed)}</strong>
                    {status === "provisional" && b.holdExpiresAt && <> by {dateTime(b.holdExpiresAt)}</>}
                  </>
                ) : (
                  <>
                    Balance to pay: <strong>{money(outstanding)}</strong>
                    {b.balanceDueOn && <> by {dateLong(b.balanceDueOn)}</>}
                  </>
                )}
              </p>
              <ActionForm action={payFromPortalAction} submitLabel={`Pay ${money(depositOwed > 0 ? depositOwed : outstanding)} by card`} inline variant="danger">
                <input type="hidden" name="bookingId" value={b.id} />
              </ActionForm>
            </div>
          )}
        </Card>

        {/* Party */}
        <Card>
          <h2 className="text-lg">Your party</h2>
          <p className="mt-1 text-sm text-muted">
            {anglers.length} angler{anglers.length === 1 ? "" : "s"}
            {nonAnglers.length ? `, ${nonAnglers.length} non-angler${nonAnglers.length === 1 ? "" : "s"}` : ""}.{" "}
            {editable
              ? `Please fill in everyone's full name by ${dateLong(namesCloseOn(b.arrivalDate))}.`
              : live
                ? "Names can no longer be changed online — call us if anything's wrong."
                : ""}
          </p>
          {editable ? (
            <div className="mt-4">
              <ActionForm action={savePartyNamesAction} submitLabel="Save names">
                <input type="hidden" name="bookingId" value={b.id} />
                <div className="space-y-2">
                  {passengers.map((p, i) => (
                    <label key={p.id} className="flex items-center gap-3">
                      <span className="w-28 shrink-0 text-sm text-muted">
                        {p.isLead ? "Lead angler" : p.role === "angler" ? `Angler ${anglers.indexOf(p) + 1}` : `Non-angler ${nonAnglers.indexOf(p) + 1}`}
                      </span>
                      <Input name={`name:${p.id}`} defaultValue={p.fullName ?? ""} placeholder="Full name" required={p.isLead} aria-label={`Name ${i + 1}`} />
                    </label>
                  ))}
                </div>
              </ActionForm>
            </div>
          ) : (
            <ul className="mt-3 grid gap-2 sm:grid-cols-2">
              {passengers.map((p) => (
                <li key={p.id} className="flex items-center justify-between rounded-xl bg-canvas px-3 py-2 text-sm">
                  <span className={p.fullName ? "font-semibold" : "italic text-muted"}>{p.fullName ?? "Name to be confirmed"}</span>
                  {p.isLead && <Pill className="bg-brand/10 text-brand">Lead</Pill>}
                </li>
              ))}
            </ul>
          )}
        </Card>

        {/* Trip information */}
        {live && (
          <Card>
            <h2 className="text-lg">Your trip</h2>
            <div className="mt-2 space-y-3 text-sm leading-relaxed">
              {info.split(/\n\s*\n/).map((para, i) => (
                <p key={i} className="whitespace-pre-line">
                  {para}
                </p>
              ))}
            </div>
            <p className="mt-4 text-sm">
              Need bait? Order from the{" "}
              <a href="https://www.lesquis.com/shop/" className="font-semibold text-brand underline">
                Les Quis bait store
              </a>{" "}
              and mention booking <strong>{b.reference}</strong>.
            </p>
          </Card>
        )}

        {/* Requests */}
        {status !== "cancelled" && (
          <Card>
            <h2 className="text-lg">Need to change something?</h2>
            <p className="mt-1 text-sm text-muted">
              Want to change your week, lake or the number in your party? Tell us here and we&apos;ll check what&apos;s available
              and get back to you.
            </p>
            <div className="mt-4">
              <ActionForm action={sendRequestAction} submitLabel="Send request">
                <input type="hidden" name="bookingId" value={b.id} />
                <textarea
                  name="message"
                  rows={3}
                  required
                  minLength={5}
                  maxLength={2000}
                  placeholder="e.g. Could we add one more angler?"
                  className="w-full rounded-xl border border-line bg-surface px-3 py-2 text-sm outline-none focus:border-brand focus:ring-2 focus:ring-brand/20"
                />
              </ActionForm>
            </div>
            {requests.length > 0 && (
              <ul className="mt-4 space-y-2 text-sm">
                {requests.map((r) => (
                  <li key={r.id} className="rounded-xl bg-canvas px-3 py-2">
                    <span className="whitespace-pre-wrap">{r.message}</span>
                    <span className="mt-1 block text-xs text-muted">
                      Sent {dateTime(r.createdAt)} · {r.status === "open" ? "We'll be in touch" : "Dealt with"}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        )}

        {status === "expired" && (
          <Notice tone="error">
            The hold on these places has ended. Call <a href="tel:+447711594854" className="font-semibold underline">+44 (0)7711 594854</a> and we&apos;ll see what we can do.
          </Notice>
        )}
      </div>
    </>
  );
}
