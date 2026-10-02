import Link from "@/components/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth/session";
import { createBookingAction } from "@/lib/bookings/actions";
import {
  addEnquiryNoteAction,
  saveEnquiryPartyAction,
  claimEnquiryAction,
  releaseEnquiryAction,
  updateEnquiryAction,
  updateEnquiryStatusAction,
} from "@/lib/enquiries/actions";
import { BOOKING_TYPE_LABELS, dateLong, dateTime, ENQUIRY_STATUS_LABELS, LAKE_PREFERENCE_LABELS } from "@/lib/format";
import { PACKAGE_LABELS } from "@/lib/pricing/season";
import { type Attribution, sourceLabel } from "@/lib/tracking/meta";
import { enquiryParty } from "@/lib/enquiries/service";
import { getEnquiry, staffWeekCheck } from "@/lib/queries";
import { db, schema } from "@/db";
import { sql } from "drizzle-orm";
import { upcomingWeeks } from "@/lib/weeks";
import { ActionForm } from "@/components/action-form";
import { EnquiryStatusBadge } from "@/components/badges";
import { PartyEditor } from "@/components/party-editor";
import { Timeline } from "@/components/timeline";
import { Card, Input, Label, PageHeader, Select } from "@/components/ui";

export default async function EnquiryPage({ params }: PageProps<"/enquiries/[id]">) {
  const user = await requireUser(["admin", "staff"]);
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const data = await getEnquiry(id);
  if (!data) notFound();
  const { enquiry: e, assignedEmail, assignedName, activity, booking } = data;
  const [check, weeks] = await Promise.all([
    e.arrivalDate ? staffWeekCheck(e.arrivalDate, e.anglers) : Promise.resolve(null),
    upcomingWeeks(),
  ]);
  const mine = e.assignedToUserId === user.id;
  const defaultType = e.lakePreference === "no_preference" ? "draw" : e.lakePreference;
  const done = e.status === "converted" || e.status === "closed";
  const party = enquiryParty(e);
  const [existing] = await db()
    .select({
      id: schema.customers.id,
      trips: sql<number>`(select count(*)::int from ${schema.bookings} b where b.customer_id = ${schema.customers.id} and b.status in ('confirmed','paid_in_full','completed'))`,
    })
    .from(schema.customers)
    .where(sql`lower(${schema.customers.email}) = ${e.email.toLowerCase()}`);

  return (
    <>
      <PageHeader
        title={`${e.firstName} ${e.lastName}`}
        intro={
          <>
            <Link href="/enquiries" className="text-brand underline">Enquiries</Link> · received {dateTime(e.createdAt)} via {e.source === "returning" ? "rebooking link (returning customer)" : e.source}
          </>
        }
        actions={
          <div className="flex flex-wrap items-center gap-3">
            <EnquiryStatusBadge status={e.status} />
            {!booking && !done && (
              <button
                type="submit"
                form="create-booking-form"
                className="rounded-[var(--radius-pill)] bg-brand px-4 py-2 text-sm font-semibold text-white hover:bg-brand-dark"
              >
                Create provisional booking
              </button>
            )}
          </div>
        }
      />

      <div className="grid gap-6 lg:grid-cols-[1fr_360px]">
        <div className="space-y-6">
          <Card>
            <h2 className="text-lg">Request</h2>
            <dl className="mt-3 grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
              <div>
                <dt className="text-muted">Arrival</dt>
                <dd className="font-semibold">{e.arrivalDate ? dateLong(e.arrivalDate) : "Not decided"}</dd>
              </div>
              <div>
                <dt className="text-muted">Package</dt>
                <dd className="font-semibold">{e.packageType ? PACKAGE_LABELS[e.packageType] : "—"}</dd>
              </div>
              <div>
                <dt className="text-muted">Party</dt>
                <dd className="font-semibold">
                  {e.anglers} angler{e.anglers === 1 ? "" : "s"}
                  {e.nonAnglers ? `, ${e.nonAnglers} non-angler${e.nonAnglers === 1 ? "" : "s"}` : ""}
                </dd>
              </div>
              <div>
                <dt className="text-muted">Lake preference</dt>
                <dd className="font-semibold">{LAKE_PREFERENCE_LABELS[e.lakePreference]}</dd>
              </div>
              <div>
                <dt className="text-muted">Email</dt>
                <dd>
                  <a className="font-semibold text-brand underline" href={`mailto:${e.email}`}>{e.email}</a>
                </dd>
              </div>
              <div>
                <dt className="text-muted">Phone</dt>
                <dd>{e.phone ? <a className="font-semibold text-brand underline" href={`tel:${e.phone}`}>{e.phone}</a> : "—"}</dd>
              </div>
            </dl>
            {e.message && <p className="mt-4 whitespace-pre-wrap rounded-xl bg-canvas p-3 text-sm">{e.message}</p>}
            {existing && !e.rebookOfBookingId && (
              <p className="mt-4 rounded-xl border border-brand/30 bg-brand/5 p-3 text-sm">
                <strong>Existing customer</strong>
                {existing.trips ? ` · ${existing.trips} trip${existing.trips === 1 ? "" : "s"} with us` : ""}.{" "}
                <Link href={`/customers/${existing.id}`} className="font-semibold text-brand underline">
                  View customer
                </Link>
              </p>
            )}
            {e.rebookOfBookingId && (
              <p className="mt-4 rounded-xl border border-ok/30 bg-ok/5 p-3 text-sm">
                <strong>Returning customer</strong> asking for the same week again.{" "}
                <Link href={`/bookings/${e.rebookOfBookingId}`} className="font-semibold text-brand underline">
                  See their last booking
                </Link>
              </p>
            )}
            <SourceDetails attribution={e.attribution as Attribution | null} />
            {e.shownBookable !== null && (
              <p className="mt-3 text-xs text-muted">The website showed this week as {e.shownBookable ? "bookable" : "not available"}.</p>
            )}
            {!booking && e.status !== "converted" && (
              <details className="group mt-4 rounded-xl border border-line" open={false}>
                <summary className="flex cursor-pointer list-none items-center justify-between px-4 py-3 text-sm font-semibold text-brand">
                  <span>Edit details (party size, week, lake, contact)</span>
                  <span className="text-muted group-open:rotate-180" aria-hidden="true">▾</span>
                </summary>
                <div className="border-t border-line p-4">
                  <ActionForm action={updateEnquiryAction} submitLabel="Save changes">
                    <input type="hidden" name="enquiryId" value={e.id} />
                    <div className="grid gap-4 sm:grid-cols-2">
                      <label className="block">
                        <Label>Anglers</Label>
                        <Input name="anglers" type="number" min={1} max={30} defaultValue={e.anglers} required />
                      </label>
                      <label className="block">
                        <Label hint="don't use fishing places">Non-anglers</Label>
                        <Input name="nonAnglers" type="number" min={0} max={20} defaultValue={e.nonAnglers} required />
                      </label>
                      <label className="block">
                        <Label>Arrival Saturday</Label>
                        <Select name="arrivalDate" defaultValue={e.arrivalDate ?? ""}>
                          <option value="">Not decided</option>
                          {e.arrivalDate && !weeks.some((w) => w.arrivalDate === e.arrivalDate) && (
                            <option value={e.arrivalDate}>{dateLong(e.arrivalDate)}</option>
                          )}
                          {weeks.map((w) => (
                            <option key={w.arrivalDate} value={w.arrivalDate}>
                              {dateLong(w.arrivalDate)} — {PACKAGE_LABELS[w.packageType]}
                            </option>
                          ))}
                        </Select>
                      </label>
                      <label className="block">
                        <Label>Lake preference</Label>
                        <Select name="lakePreference" defaultValue={e.lakePreference}>
                          {Object.entries(LAKE_PREFERENCE_LABELS).map(([k, v]) => (
                            <option key={k} value={k}>
                              {v}
                            </option>
                          ))}
                        </Select>
                      </label>
                      <label className="block">
                        <Label>First name</Label>
                        <Input name="firstName" defaultValue={e.firstName} required />
                      </label>
                      <label className="block">
                        <Label>Last name</Label>
                        <Input name="lastName" defaultValue={e.lastName} required />
                      </label>
                      <label className="block">
                        <Label>Email</Label>
                        <Input name="email" type="email" defaultValue={e.email} required />
                      </label>
                      <label className="block">
                        <Label>Phone</Label>
                        <Input name="phone" defaultValue={e.phone ?? ""} />
                      </label>
                    </div>
                  </ActionForm>
                </div>
              </details>
            )}
          </Card>

          {check?.week && check.left && (
            <Card>
              <h2 className="text-lg">Availability right now — {dateLong(e.arrivalDate!)}</h2>
              <p className="mt-1 text-sm text-muted">
                Draw places left: <strong className="text-ink">{check.left.draw}</strong> of {check.left.drawCapacity} · Elf swims left:{" "}
                <strong className="text-ink">{check.left.elf}</strong> · Bay places left:{" "}
                <strong className="text-ink">{check.left.bay}</strong> of {check.settings?.bay}
              </p>
              <ul className="mt-3 grid gap-2 sm:grid-cols-2">
                {check.fits.map((f) => (
                  <li key={f.type} className={`rounded-xl border p-3 text-sm ${f.fits ? "border-ok/30 bg-ok/5" : "border-line bg-canvas"}`}>
                    <p className="font-semibold">
                      {f.fits ? "✓" : "✕"} {BOOKING_TYPE_LABELS[f.type]}
                    </p>
                    {!f.fits && f.reason && <p className="mt-0.5 text-xs text-muted">{f.reason}</p>}
                  </li>
                ))}
              </ul>
            </Card>
          )}

          {booking ? (
            <Card>
              <h2 className="text-lg">Converted</h2>
              <p className="mt-2 text-sm">
                This enquiry became booking{" "}
                <Link href={`/bookings/${booking.id}`} className="font-bold text-brand underline">
                  {booking.reference}
                </Link>
                .
              </p>
            </Card>
          ) : !done ? (
            <Card id="create-booking" className="scroll-mt-6">
              <h2 className="text-lg">Create provisional booking</h2>
              <p className="mt-1 text-sm text-muted">
                Holds the places for the season&apos;s hold period while the customer pays the deposit. Availability is checked
                again when you save.
              </p>
              <div className="mt-4">
                <ActionForm
                  id="create-booking-form"
                  key={`${e.arrivalDate}-${e.lakePreference}-${e.firstName}-${e.lastName}-${e.email}-${e.phone}`}
                  action={createBookingAction}
                  submitLabel="Create provisional booking"
                >
                  <input type="hidden" name="enquiryId" value={e.id} />
                  <div className="grid gap-4 sm:grid-cols-2">
                    <label className="block">
                      <Label>Arrival Saturday</Label>
                      <Select name="arrivalDate" defaultValue={e.arrivalDate ?? ""} required>
                        <option value="" disabled>
                          Choose a week
                        </option>
                        {weeks.map((w) => (
                          <option key={w.arrivalDate} value={w.arrivalDate}>
                            {dateLong(w.arrivalDate)} — {PACKAGE_LABELS[w.packageType]}
                          </option>
                        ))}
                      </Select>
                    </label>
                    <label className="block">
                      <Label>Booking type</Label>
                      <Select name="bookingType" defaultValue={defaultType}>
                        {Object.entries(BOOKING_TYPE_LABELS).map(([k, v]) => (
                          <option key={k} value={k}>
                            {v}
                          </option>
                        ))}
                      </Select>
                    </label>
                    <label className="block">
                      <Label>Lead contact first name</Label>
                      <Input name="firstName" defaultValue={e.firstName} required />
                    </label>
                    <label className="block">
                      <Label>Last name</Label>
                      <Input name="lastName" defaultValue={e.lastName} required />
                    </label>
                    <label className="block">
                      <Label>Email</Label>
                      <Input name="email" type="email" defaultValue={e.email} required />
                    </label>
                    <label className="block">
                      <Label>Phone</Label>
                      <Input name="phone" defaultValue={e.phone ?? ""} />
                    </label>
                  </div>
                  <PartyEditor
                    key={`${e.anglers}-${e.nonAnglers}`}
                    leadName={`${e.firstName} ${e.lastName}`}
                    initialAnglers={party.anglers}
                    initialNonAnglers={party.nonAnglers}
                    onSave={saveEnquiryPartyAction.bind(null, e.id)}
                  />
                  <p className="-mt-1 text-xs text-muted">
                    Names are saved to this enquiry as you go, so you can take them down now and create the booking later.
                    Blank names show as TBC.
                  </p>
                  <details className="rounded-xl bg-canvas p-3 text-sm">
                    <summary className="cursor-pointer font-semibold">Price adjustment (optional)</summary>
                    <div className="mt-3 grid gap-3 sm:grid-cols-[140px_1fr]">
                      <label className="block">
                        <Label hint="£, e.g. -50">Amount</Label>
                        <Input name="adjustment" placeholder="0" />
                      </label>
                      <label className="block">
                        <Label>Reason</Label>
                        <Input name="adjustmentReason" placeholder="e.g. returning group discount" />
                      </label>
                    </div>
                  </details>
                </ActionForm>
              </div>
            </Card>
          ) : null}
        </div>

        <div className="space-y-6">
          <Card>
            <h2 className="text-lg">Handling</h2>
            <p className="mt-2 text-sm">
              {e.assignedToUserId ? (
                <>
                  With <strong>{mine ? "you" : assignedName || assignedEmail}</strong>
                </>
              ) : (
                <span className="font-semibold text-accent">Nobody has picked this up yet.</span>
              )}
            </p>
            <div className="mt-3">
              {!e.assignedToUserId ? (
                <ActionForm action={claimEnquiryAction} submitLabel="Pick this up" inline>
                  <input type="hidden" name="enquiryId" value={e.id} />
                </ActionForm>
              ) : mine || user.role === "admin" ? (
                <ActionForm action={releaseEnquiryAction} submitLabel="Release" inline>
                  <input type="hidden" name="enquiryId" value={e.id} />
                </ActionForm>
              ) : null}
            </div>

            {e.status !== "converted" && (
              <div className="mt-5 border-t border-line pt-4">
                <ActionForm action={updateEnquiryStatusAction} submitLabel="Update">
                  <input type="hidden" name="enquiryId" value={e.id} />
                  <label className="block">
                    <Label>Status</Label>
                    <Select name="status" defaultValue={e.status}>
                      {(["new", "contacted", "waiting_for_customer", "waitlist", "closed"] as const).map((s) => (
                        <option key={s} value={s}>
                          {ENQUIRY_STATUS_LABELS[s]}
                        </option>
                      ))}
                    </Select>
                  </label>
                  <label className="block">
                    <Label hint="optional">Follow up on</Label>
                    <Input type="date" name="followUpOn" defaultValue={e.followUpOn ?? ""} />
                  </label>
                </ActionForm>
              </div>
            )}
          </Card>

          <Card>
            <h2 className="text-lg">Notes & history</h2>
            <div className="mt-3">
              <ActionForm action={addEnquiryNoteAction} submitLabel="Add note">
                <input type="hidden" name="enquiryId" value={e.id} />
                <textarea
                  name="note"
                  rows={3}
                  placeholder="e.g. Called, left voicemail"
                  className="w-full rounded-xl border border-line bg-surface px-3 py-2 text-sm outline-none focus:border-brand focus:ring-2 focus:ring-brand/20"
                />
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

function SourceDetails({ attribution: a }: { attribution: Attribution | null }) {
  const label = sourceLabel(a);
  if (!a || (!label && !a.page)) return null;
  const rows: Array<[string, string | undefined]> = [
    ["Campaign", a.utm_campaign],
    ["Ad", a.utm_content],
    ["Medium", a.utm_medium],
    ["Keyword", a.utm_term],
    ["Enquired on", a.page?.replace(/^https?:\/\//, "").split("?")[0]],
  ];
  return (
    <div className="mt-4 rounded-xl border border-line p-3 text-sm">
      <p>
        <span className="text-muted">Came from </span>
        <span className="font-semibold">{label ?? "lesquis.com (direct)"}</span>
        {a.fbclid && <span className="ml-2 text-xs text-muted">(ad click tracked)</span>}
      </p>
      <dl className="mt-1 grid gap-x-4 gap-y-0.5 sm:grid-cols-2">
        {rows
          .filter(([, v]) => v)
          .map(([k, v]) => (
            <div key={k} className="flex gap-2">
              <dt className="text-muted">{k}</dt>
              <dd className="min-w-0 truncate">{v}</dd>
            </div>
          ))}
      </dl>
    </div>
  );
}
