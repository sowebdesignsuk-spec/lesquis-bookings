import Link from "@/components/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth/session";
import {
  addBookingNoteAction,
  cancelBookingAction,
  extendHoldAction,
  recordPaymentAction,
  refundAction,
  confirmTransferAction,
  dismissTransferAction,
  inviteToPortalAction,
  resolveRequestAction,
  sendConfirmationAction,
  sendPaymentLinkAction,
  updateBookingAction,
} from "@/lib/bookings/actions";
import { stripeMode } from "@/lib/payments/stripe";
import { sendRebookOfferAction } from "@/lib/rebook/actions";
import { ordersForBooking } from "@/lib/bait/service";
import { sameWeekNextYear } from "@/lib/rebook/service";
import { db, schema } from "@/db";
import { eq } from "drizzle-orm";
import { BOOKING_TYPE_LABELS, dateLong, dateShort, dateTime, money, relative } from "@/lib/format";
import { departureDate, PACKAGE_LABELS } from "@/lib/pricing/season";
import { getBooking } from "@/lib/queries";
import { upcomingWeeks } from "@/lib/weeks";
import { ActionForm } from "@/components/action-form";
import { BookingStatusBadge, Pill } from "@/components/badges";
import { PartyEditor } from "@/components/party-editor";
import { Timeline } from "@/components/timeline";
import { Card, Input, Label, Notice, PageHeader, Select } from "@/components/ui";

const textarea =
  "w-full rounded-xl border border-line bg-surface px-3 py-2 text-sm outline-none focus:border-brand focus:ring-2 focus:ring-brand/20";

export default async function BookingPage({ params, searchParams }: PageProps<"/bookings/[id]">) {
  const user = await requireUser(["admin", "staff", "bailiff"]);
  const canEdit = user.role !== "bailiff";
  const { id } = await params;
  const { created } = await searchParams;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const data = await getBooking(id);
  if (!data) notFound();
  const { booking: b, customer: c, status, passengers, payments, activity, paidPence, enquiry, otherBookings, customerRequests, pendingTransfers } = data;

  const anglers = passengers.filter((p) => p.role === "angler");
  const nonAnglers = passengers.filter((p) => p.role === "non_angler");
  const outstanding = Math.max(0, b.quotedTotalPence - paidPence);
  const depositOutstanding = Math.max(0, b.depositDuePence - paidPence);
  const closed = status === "cancelled" || status === "completed";
  const needsReview = payments.some((p) => p.needsReview) && (status === "expired" || status === "cancelled");
  const isAdmin = user.role === "admin";
  const refundedOf = (id: string) =>
    payments.filter((r) => r.kind === "refund" && r.refundOfPaymentId === id).reduce((sum, r) => sum + r.amountPence, 0);
  const cardMode = stripeMode();
  const openRequests = customerRequests.filter((r) => r.status === "open");
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Europe/London" });
  const weeks = canEdit && !closed ? await upcomingWeeks() : [];
  const baitOrders = await ordersForBooking(db(), b.id);
  const tripOver = departureDate(b.arrivalDate) <= today && status !== "cancelled" && status !== "expired";
  const [rebookOffer] = tripOver
    ? await db().select().from(schema.rebookOffers).where(eq(schema.rebookOffers.bookingId, b.id))
    : [];
  if (canEdit && !closed && !weeks.some((w) => w.arrivalDate === b.arrivalDate))
    weeks.unshift({ arrivalDate: b.arrivalDate, packageType: b.packageType, open: true });

  return (
    <>
      <PageHeader
        title={b.reference}
        intro={
          <>
            <Link href="/bookings" className="text-brand underline">Bookings</Link> ·{" "}
            <Link href={`/weeks/${b.arrivalDate}`} className="text-brand underline">
              {dateLong(b.arrivalDate)} → {dateShort(departureDate(b.arrivalDate))}
            </Link>{" "}
            · {BOOKING_TYPE_LABELS[b.bookingType]} · {PACKAGE_LABELS[b.packageType]}
          </>
        }
        actions={<BookingStatusBadge status={status} />}
      />

      <div className="mb-6 space-y-3">
        {created && <Notice tone="ok">Provisional booking created. The places are held until the deadline below.</Notice>}
        {needsReview && (
          <Notice tone="error">
            {status === "cancelled"
              ? "A card payment arrived after this booking was cancelled. Refund it below or rebook the customer."
              : "A payment was recorded after this hold expired and the places had been taken. Contact the customer to agree another week or a refund."}
          </Notice>
        )}
        {status === "expired" && !needsReview && (
          <Notice tone="error">The hold expired and the places have been released. You can reinstate it below if space is still free.</Notice>
        )}
      </div>

      <div className="grid gap-6 lg:grid-cols-[1fr_360px]">
        <div className="space-y-6">
          {canEdit &&
            pendingTransfers.map((t) => (
              <Card key={t.id} className="border-2 border-warn/60">
                <h2 className="text-lg">Bank transfer to check</h2>
                <p className="mt-1 text-sm">
                  {c.firstName} says they sent <strong>{money(t.transferReportedPence ?? 0)}</strong>
                  {t.transferReportedAt && <> on {dateTime(t.transferReportedAt)}</>} with the reference{" "}
                  <strong className="font-mono">{b.reference}</strong>. Check your bank account, then confirm.
                </p>
                <div className="mt-4 flex flex-wrap items-end gap-3">
                  <ActionForm action={confirmTransferAction} submitLabel="Confirm received" inline variant="primary" className="items-end! gap-3!">
                    <input type="hidden" name="requestId" value={t.id} />
                    <label className="text-sm">
                      <span className="mb-1 block font-semibold">Amount arrived (£)</span>
                      <Input name="amount" inputMode="decimal" defaultValue={((t.transferReportedPence ?? 0) / 100).toString()} className="w-32!" />
                    </label>
                    <label className="text-sm">
                      <span className="mb-1 block font-semibold">Date</span>
                      <Input type="date" name="paidOn" defaultValue={today} className="w-auto!" />
                    </label>
                  </ActionForm>
                  <ActionForm action={dismissTransferAction} submitLabel="Not received" inline>
                    <input type="hidden" name="requestId" value={t.id} />
                  </ActionForm>
                </div>
              </Card>
            ))}

          {/* Money & hold */}
          <Card>
            <div className="grid gap-4 sm:grid-cols-4">
              {[
                ["Total", money(b.quotedTotalPence)],
                ["Deposit", money(b.depositDuePence)],
                ["Paid", money(paidPence)],
                ["Outstanding", money(outstanding)],
              ].map(([k, v]) => (
                <div key={k}>
                  <p className="text-xs uppercase tracking-wide text-muted">{k}</p>
                  <p className="text-xl font-bold tabular-nums">{v}</p>
                </div>
              ))}
            </div>
            {b.adjustmentPence !== 0 && (
              <p className="mt-3 text-xs text-muted">
                Includes an adjustment of {money(b.adjustmentPence)}
                {b.adjustmentReason ? ` — ${b.adjustmentReason}` : ""}.
              </p>
            )}
            <div className="mt-4 flex flex-wrap gap-x-6 gap-y-2 border-t border-line pt-4 text-sm">
              {(status === "provisional" || status === "expired") && b.holdExpiresAt && (
                <p>
                  <span className="text-muted">Hold {status === "expired" ? "expired" : "ends"}:</span>{" "}
                  <strong className={status === "expired" ? "text-accent" : ""}>
                    {dateTime(b.holdExpiresAt)} ({relative(b.holdExpiresAt)})
                  </strong>
                </p>
              )}
              {status === "provisional" && depositOutstanding > 0 && (
                <p>
                  <span className="text-muted">Deposit still to pay:</span> <strong>{money(depositOutstanding)}</strong>
                </p>
              )}
              {b.balanceDueOn && outstanding > 0 && (
                <p>
                  <span className="text-muted">Balance due:</span>{" "}
                  <strong className={b.balanceDueOn < today ? "text-accent" : ""}>
                    {dateLong(b.balanceDueOn)}
                    {b.balanceDueOn < today && " · overdue"}
                  </strong>
                </p>
              )}
            </div>
            {canEdit && (status === "provisional" || status === "expired") && (
              <div className="mt-4">
                <ActionForm action={extendHoldAction} submitLabel={status === "expired" ? "Reinstate hold" : "Extend hold"} inline>
                  <input type="hidden" name="bookingId" value={b.id} />
                  <Select name="hours" defaultValue="24" className="w-auto!">
                    <option value="24">by 24 hours</option>
                    <option value="48">by 48 hours</option>
                    <option value="72">by 3 days</option>
                    <option value="168">by 7 days</option>
                  </Select>
                </ActionForm>
              </div>
            )}
          </Card>

          {/* Party */}
          <Card>
            <h2 className="text-lg">
              Party · {anglers.length} angler{anglers.length === 1 ? "" : "s"}
              {nonAnglers.length ? `, ${nonAnglers.length} non-angler${nonAnglers.length === 1 ? "" : "s"}` : ""}
            </h2>
            <ul className="mt-3 grid gap-2 sm:grid-cols-2">
              {passengers.map((p) => (
                <li key={p.id} className="flex items-center justify-between rounded-xl bg-canvas px-3 py-2 text-sm">
                  <span className={p.fullName ? "font-semibold" : "italic text-muted"}>{p.fullName ?? "Name TBC"}</span>
                  <span className="flex gap-1">
                    {p.isLead && <Pill className="bg-brand/10 text-brand">Lead</Pill>}
                    <Pill className="bg-surface text-muted">{p.role === "angler" ? "Angler" : "Non-angler"}</Pill>
                  </span>
                </li>
              ))}
            </ul>
            {canEdit && !closed && status !== "expired" && (
              <details className="mt-4 rounded-xl border border-line p-4">
                <summary className="cursor-pointer text-sm font-semibold text-brand">Change week, type or party</summary>
                <div className="mt-4">
                  <ActionForm action={updateBookingAction} submitLabel="Save changes">
                    <input type="hidden" name="bookingId" value={b.id} />
                    <div className="grid gap-4 sm:grid-cols-2">
                      <label className="block">
                        <Label>Arrival Saturday</Label>
                        <Select name="arrivalDate" defaultValue={b.arrivalDate}>
                          {weeks.map((w) => (
                            <option key={w.arrivalDate} value={w.arrivalDate}>
                              {dateLong(w.arrivalDate)} — {PACKAGE_LABELS[w.packageType]}
                            </option>
                          ))}
                        </Select>
                      </label>
                      <label className="block">
                        <Label>Booking type</Label>
                        <Select name="bookingType" defaultValue={b.bookingType}>
                          {Object.entries(BOOKING_TYPE_LABELS).map(([k, v]) => (
                            <option key={k} value={k}>
                              {v}
                            </option>
                          ))}
                        </Select>
                      </label>
                    </div>
                    <PartyEditor initialAnglers={anglers.map((p) => p.fullName)} initialNonAnglers={nonAnglers.map((p) => p.fullName)} />
                    <p className="text-xs text-muted">Saving re-checks availability and recalculates the price and deposit.</p>
                  </ActionForm>
                </div>
              </details>
            )}
          </Card>

          {/* Payments */}
          <Card>
            <h2 className="text-lg">Payments</h2>
            {payments.length === 0 ? (
              <p className="mt-2 text-sm text-muted">No payments yet.</p>
            ) : (
              <ul className="mt-3 divide-y divide-line text-sm">
                {payments.map((p) => {
                  const refundable = p.kind !== "refund" && p.status === "succeeded" ? p.amountPence - refundedOf(p.id) : 0;
                  return (
                    <li key={p.id} className="py-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className={p.kind === "refund" ? "text-accent" : ""}>
                          <strong className="tabular-nums">
                            {p.kind === "refund" ? "−" : ""}
                            {money(p.amountPence)}
                          </strong>{" "}
                          {p.kind} · {p.method === "stripe" ? "card (Stripe)" : p.method.replace("_", " ")}
                          {p.reference && <span className="text-muted"> · {p.reference}</span>}
                        </span>
                        <span className="text-xs text-muted">
                          {p.paidAt ? dateTime(p.paidAt) : p.status}
                          {p.needsReview && <span className="ml-2 font-semibold text-accent">needs review</span>}
                        </span>
                      </div>
                      {isAdmin && refundable > 0 && (
                        <details className="mt-2">
                          <summary className="cursor-pointer text-xs font-semibold text-accent">Refund this payment</summary>
                          <div className="mt-2 rounded-xl border border-line p-3">
                            <ActionForm action={refundAction} submitLabel="Refund">
                              <input type="hidden" name="paymentId" value={p.id} />
                              <div className="grid gap-3 sm:grid-cols-[140px_1fr]">
                                <label className="block">
                                  <Label>Amount (£)</Label>
                                  <Input name="amount" inputMode="decimal" defaultValue={(refundable / 100).toString()} required />
                                </label>
                                <label className="block">
                                  <Label>Reason</Label>
                                  <Input name="reason" required placeholder="e.g. Cancelled more than 30 days before arrival" />
                                </label>
                              </div>
                              <label className="flex items-center gap-2 text-sm">
                                <input type="checkbox" name="confirm" className="accent-[var(--lq-coral)]" />
                                {p.method === "stripe"
                                  ? "Refund this amount to the customer's card through Stripe."
                                  : "I've already sent this money back; record the refund."}
                              </label>
                            </ActionForm>
                          </div>
                        </details>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
            {canEdit && !closed && (
              <details className="mt-4 rounded-xl border border-line p-4" open={status === "provisional" && payments.length === 0}>
                <summary className="cursor-pointer text-sm font-semibold text-brand">Record a bank transfer or cash payment</summary>
                <div className="mt-4">
                  <ActionForm action={recordPaymentAction} submitLabel="Record payment">
                    <input type="hidden" name="bookingId" value={b.id} />
                    <div className="grid gap-4 sm:grid-cols-2">
                      <label className="block">
                        <Label>Payment for</Label>
                        <Select name="kind" defaultValue={paidPence < b.depositDuePence ? "deposit" : "balance"}>
                          <option value="deposit">Deposit</option>
                          <option value="balance">Balance</option>
                        </Select>
                      </label>
                      <label className="block">
                        <Label>Amount (£)</Label>
                        <Input
                          name="amount"
                          inputMode="decimal"
                          defaultValue={((paidPence < b.depositDuePence ? depositOutstanding : outstanding) / 100).toString()}
                          required
                        />
                      </label>
                      <label className="block">
                        <Label>Method</Label>
                        <Select name="method" defaultValue="bank_transfer">
                          <option value="bank_transfer">Bank transfer</option>
                          <option value="cash">Cash</option>
                          <option value="other">Other</option>
                        </Select>
                      </label>
                      <label className="block">
                        <Label>Date received</Label>
                        <Input type="date" name="paidOn" defaultValue={today} required />
                      </label>
                    </div>
                    <label className="block">
                      <Label hint="optional">Reference</Label>
                      <Input name="reference" placeholder="e.g. bank reference" />
                    </label>
                    <p className="text-xs text-muted">
                      Paying the deposit confirms the booking. Paying the total marks it paid in full.
                    </p>
                  </ActionForm>
                </div>
              </details>
            )}
          </Card>

          {canEdit && !closed && status !== "expired" && (
            <Card>
              <h2 className="text-lg">Payment link & emails</h2>
              <p className="mt-1 text-sm text-muted">
                The link shows your bank details and the booking reference to quote, lets the customer choose the deposit or the
                full amount, and offers card payment where it&apos;s switched on. It always shows what&apos;s owed at that moment.
                {cardMode === "test" && " Stripe is in test mode — no real money is taken."}
              </p>
              {outstanding > 0 && (
                <div className="mt-4">
                  <ActionForm action={sendPaymentLinkAction} submitLabel="Create payment link">
                    <input type="hidden" name="bookingId" value={b.id} />
                    <div className="grid gap-4 sm:grid-cols-2">
                      <label className="block">
                        <Label>Payment for</Label>
                        <Select name="kind" defaultValue={depositOutstanding > 0 ? "deposit" : "balance"}>
                          {depositOutstanding > 0 && <option value="deposit">Deposit · {money(depositOutstanding)}</option>}
                          <option value="balance">Full balance · {money(outstanding)}</option>
                        </Select>
                      </label>
                      <label className="block">
                        <Label>Send it</Label>
                        <Select name="send" defaultValue="email">
                          <option value="email">Email it to {c.firstName}</option>
                          <option value="copy">Just give me the link</option>
                        </Select>
                      </label>
                    </div>
                  </ActionForm>
                </div>
              )}
              {(status === "confirmed" || status === "paid_in_full") && (
                <div className="mt-4 border-t border-line pt-4">
                  <ActionForm action={sendConfirmationAction} submitLabel="Email booking details" inline>
                    <input type="hidden" name="bookingId" value={b.id} />
                    <span className="text-sm text-muted">Dates, party names, what&apos;s paid and what&apos;s due, with the PDF attached.</span>
                  </ActionForm>
                </div>
              )}
            </Card>
          )}

          {canEdit && !closed && (
            <Card>
              <details>
                <summary className="cursor-pointer text-sm font-semibold text-accent">Cancel this booking</summary>
                <div className="mt-4">
                  <ActionForm action={cancelBookingAction} submitLabel="Cancel booking">
                    <input type="hidden" name="bookingId" value={b.id} />
                    <label className="block">
                      <Label>Reason</Label>
                      <Input name="reason" required placeholder="e.g. Customer changed plans" />
                    </label>
                    <label className="flex items-center gap-2 text-sm">
                      <input type="checkbox" name="confirm" className="accent-[var(--lq-coral)]" />
                      I understand this releases the places. Refunds are handled separately.
                    </label>
                  </ActionForm>
                </div>
              </details>
            </Card>
          )}
        </div>

        <div className="space-y-6">
          {customerRequests.length > 0 && (
            <Card className={openRequests.length ? "border-accent/50" : ""}>
              <h2 className="text-lg">Requests from the customer</h2>
              <ul className="mt-3 space-y-3">
                {customerRequests.map((r) => (
                  <li key={r.id} className="rounded-xl bg-canvas p-3 text-sm">
                    <p className="whitespace-pre-wrap">{r.message}</p>
                    <p className="mt-1 text-xs text-muted">
                      {dateTime(r.createdAt)} · {r.status === "open" ? "Waiting for us" : `Done ${r.resolvedAt ? dateTime(r.resolvedAt) : ""}`}
                    </p>
                    {r.status === "open" && canEdit && (
                      <div className="mt-2">
                        <ActionForm action={resolveRequestAction} submitLabel="Mark as done" inline>
                          <input type="hidden" name="requestId" value={r.id} />
                        </ActionForm>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            </Card>
          )}

          <Card>
            <h2 className="text-lg">Lead contact</h2>
            <p className="mt-2 font-semibold">
              {canEdit ? (
                <Link href={`/customers/${c.id}`} className="text-brand hover:underline">
                  {c.firstName} {c.lastName}
                </Link>
              ) : (
                <>
                  {c.firstName} {c.lastName}
                </>
              )}
            </p>
            <p className="text-sm">
              <a className="text-brand underline" href={`mailto:${c.email}`}>{c.email}</a>
            </p>
            {c.phone && (
              <p className="text-sm">
                <a className="text-brand underline" href={`tel:${c.phone}`}>{c.phone}</a>
              </p>
            )}
            {enquiry && (
              <p className="mt-3 text-sm">
                From{" "}
                <Link href={`/enquiries/${enquiry.id}`} className="text-brand underline">
                  enquiry received {dateTime(enquiry.createdAt)}
                </Link>
              </p>
            )}
            {otherBookings.length > 0 && (
              <div className="mt-4 border-t border-line pt-3">
                <p className="text-xs font-semibold uppercase tracking-wide text-muted">Other bookings</p>
                <ul className="mt-2 space-y-1 text-sm">
                  {otherBookings.map((o) => (
                    <li key={o.id}>
                      <Link href={`/bookings/${o.id}`} className="text-brand underline">{o.reference}</Link> · {dateShort(o.arrivalDate)}{" "}
                      {o.arrivalDate.slice(0, 4)} · {o.status.replaceAll("_", " ")}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </Card>

          {baitOrders.length > 0 && (
            <Card>
              <h2 className="text-lg">Bait orders</h2>
              <ul className="mt-2 divide-y divide-line text-sm">
                {baitOrders.map((o) => (
                  <li key={o.id} className="py-2">
                    <p className="flex justify-between gap-2 font-semibold">
                      <span>Order #{o.wooNumber}</span>
                      <span className="tabular-nums">{money(o.totalPence)}</span>
                    </p>
                    <p className="text-muted">
                      {(o.items as Array<{ name: string; quantity: number }>).map((it) => `${it.quantity} × ${it.name}`).join(", ")}
                    </p>
                    <p className="text-xs text-muted">
                      {o.status}
                      {o.preparedAt ? " · ready" : ""} · matched by {o.matchedBy}
                    </p>
                  </li>
                ))}
              </ul>
              <Link href={`/bait?week=${b.arrivalDate}`} className="mt-2 inline-block text-sm font-semibold text-brand underline">
                Bait prep for this week
              </Link>
            </Card>
          )}

          {canEdit && (
            <Card>
              <h2 className="text-lg">Documents</h2>
              <p className="mt-1 text-sm text-muted">Always up to date with the latest names and payments.</p>
              <div className="mt-3 flex flex-wrap gap-2 text-sm">
                <a href={`/bookings/${b.id}/confirmation.pdf?view`} target="_blank" rel="noopener" className="rounded-lg border border-line px-3 py-1.5 font-semibold text-brand hover:bg-canvas">
                  Booking confirmation (PDF)
                </a>
                <a href={`/bookings/${b.id}/invoice.pdf?view`} target="_blank" rel="noopener" className="rounded-lg border border-line px-3 py-1.5 font-semibold text-brand hover:bg-canvas">
                  Invoice (PDF)
                </a>
              </div>
            </Card>
          )}

          {canEdit && status !== "cancelled" && (
            <Card>
              <h2 className="text-lg">Customer portal</h2>
              <p className="mt-1 text-sm text-muted">
                {c.firstName} can see this booking online, add party names, pay by card and read the trip information at{" "}
                <span className="font-semibold">/my</span>.
              </p>
              <div className="mt-3">
                <ActionForm action={inviteToPortalAction} submitLabel="Send portal link" inline>
                  <input type="hidden" name="bookingId" value={b.id} />
                  <input type="hidden" name="email" value={c.email} />
                </ActionForm>
              </div>
            </Card>
          )}

          {canEdit && tripOver && (
            <Card>
              <h2 className="text-lg">Same week next year</h2>
              {rebookOffer?.usedAt ? (
                <p className="mt-1 text-sm">
                  {c.firstName} has asked to rebook for {dateLong(rebookOffer.arrivalDate)}.{" "}
                  {rebookOffer.enquiryId && (
                    <Link href={`/enquiries/${rebookOffer.enquiryId}`} className="font-semibold text-brand underline">
                      Open the enquiry
                    </Link>
                  )}
                </p>
              ) : (
                <>
                  <p className="mt-1 text-sm text-muted">
                    Send {c.firstName} a one-click link to ask for <strong>{dateLong(sameWeekNextYear(b.arrivalDate))}</strong>.
                    {rebookOffer ? " A link has been sent before; sending again replaces it." : ""}
                  </p>
                  <div className="mt-3">
                    <ActionForm action={sendRebookOfferAction} submitLabel="Send rebooking link" inline>
                      <input type="hidden" name="bookingId" value={b.id} />
                      <Select name="send" defaultValue="email" className="w-auto!">
                        <option value="email">Email it</option>
                        <option value="copy">Just give me the link</option>
                      </Select>
                    </ActionForm>
                  </div>
                </>
              )}
            </Card>
          )}

          <Card>
            <h2 className="text-lg">Notes & history</h2>
            <div className="mt-3">
              <ActionForm action={addBookingNoteAction} submitLabel="Add note">
                <input type="hidden" name="bookingId" value={b.id} />
                <textarea name="note" rows={3} placeholder="e.g. Sent deposit details by email" className={textarea} />
              </ActionForm>
            </div>
            <div className="mt-5">
              <Timeline items={activity} />
            </div>
          </Card>
        </div>
      </div>
    </>
  );
}
