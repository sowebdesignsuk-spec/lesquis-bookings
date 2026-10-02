import Link from "@/components/link";
import { notFound } from "next/navigation";
import { db } from "@/db";
import { requireUser } from "@/lib/auth/session";
import { updateCustomerAction } from "@/lib/customers/actions";
import { getCustomer } from "@/lib/customers/service";
import { BOOKING_TYPE_LABELS, dateLong, dateShort, dateTime, LAKE_PREFERENCE_LABELS, money } from "@/lib/format";
import { ActionForm } from "@/components/action-form";
import { BookingStatusBadge, EmptyState, EnquiryStatusBadge, Pill } from "@/components/badges";
import { Card, Input, Label, PageHeader } from "@/components/ui";

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl border border-line bg-surface px-4 py-3 shadow-sm">
      <p className="text-xs text-muted">{label}</p>
      <p className="text-lg font-extrabold tabular-nums">{value}</p>
    </div>
  );
}

export default async function CustomerPage({ params }: PageProps<"/customers/[id]">) {
  await requireUser(["admin", "staff"]);
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const data = await getCustomer(db(), id);
  if (!data) notFound();
  const { customer: c, bookings, enquiries, baitOrders, totals } = data;
  const openEnquiries = enquiries.filter((e) => !["converted", "closed"].includes(e.status));

  return (
    <>
      <PageHeader
        title={`${c.firstName} ${c.lastName}`}
        intro={
          <>
            <Link href="/customers" className="text-brand underline">Customers</Link> · customer since {dateLong(c.createdAt.toISOString().slice(0, 10))}
          </>
        }
        actions={
          <Link
            href={`/bookings/new?customer=${c.id}`}
            className="rounded-[var(--radius-pill)] bg-brand px-4 py-2 text-sm font-semibold text-white hover:bg-brand-dark"
          >
            + New booking
          </Link>
        }
      />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_380px]">
        <div className="min-w-0 space-y-6">
          <div className="grid gap-3 sm:grid-cols-4">
            <Stat label="Trips" value={String(totals.trips)} />
            <Stat label="Booked value" value={money(totals.valuePence)} />
            <Stat label="Paid" value={money(totals.paidPence)} />
            <Stat label="Still to pay" value={money(totals.outstandingPence)} />
          </div>

          <Card>
            <h2 className="text-lg">Bookings</h2>
            {bookings.length === 0 ? (
              <div className="mt-3">
                <EmptyState>No bookings yet.</EmptyState>
              </div>
            ) : (
              <ul className="mt-3 divide-y divide-line">
                {bookings.map(({ booking: b, status, anglers, nonAnglers, paid }) => (
                  <li key={b.id}>
                    <Link href={`/bookings/${b.id}`} className="-mx-2 flex flex-wrap items-center justify-between gap-3 rounded-lg px-2 py-3 hover:bg-canvas">
                      <span>
                        <span className="font-bold text-brand">{b.reference}</span>{" "}
                        <span className="font-semibold">· {dateLong(b.arrivalDate)}</span>
                        <span className="block text-xs text-muted">
                          {BOOKING_TYPE_LABELS[b.bookingType]} · {anglers} angler{anglers === 1 ? "" : "s"}
                          {nonAnglers ? `, ${nonAnglers} non-angler${nonAnglers === 1 ? "" : "s"}` : ""}
                        </span>
                      </span>
                      <span className="flex items-center gap-3 text-sm">
                        <span className="text-right tabular-nums">
                          {money(b.quotedTotalPence)}
                          {status !== "cancelled" && status !== "expired" && b.quotedTotalPence - paid > 0 && (
                            <span className="block text-xs text-muted">{money(b.quotedTotalPence - paid)} to pay</span>
                          )}
                        </span>
                        <BookingStatusBadge status={status} />
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card>
            <h2 className="text-lg">
              Enquiries {openEnquiries.length > 0 && <Pill className="ml-1 bg-accent/10 text-accent">{openEnquiries.length} open</Pill>}
            </h2>
            {enquiries.length === 0 ? (
              <p className="mt-1 text-sm text-muted">None.</p>
            ) : (
              <ul className="mt-2 divide-y divide-line text-sm">
                {enquiries.map((e) => (
                  <li key={e.id}>
                    <Link href={`/enquiries/${e.id}`} className="-mx-2 flex flex-wrap items-center justify-between gap-2 rounded-lg px-2 py-2.5 hover:bg-canvas">
                      <span>
                        <span className="font-semibold">{e.arrivalDate ? `Sat ${dateShort(e.arrivalDate)}` : "No date"}</span>
                        <span className="text-muted">
                          {" "}
                          · {e.anglers} angler{e.anglers === 1 ? "" : "s"} · {LAKE_PREFERENCE_LABELS[e.lakePreference]} · via{" "}
                          {e.source === "returning" ? "rebook link" : e.source} · {dateTime(e.createdAt)}
                        </span>
                      </span>
                      <EnquiryStatusBadge status={e.status} />
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          {baitOrders.length > 0 && (
            <Card>
              <h2 className="text-lg">Bait orders</h2>
              <ul className="mt-2 divide-y divide-line text-sm">
                {baitOrders.map((o) => (
                  <li key={o.id} className="flex justify-between gap-3 py-2">
                    <span>
                      <span className="font-semibold">#{o.wooNumber}</span>{" "}
                      <span className="text-muted">
                        {(o.items as Array<{ name: string; quantity: number }>).map((it) => `${it.quantity} × ${it.name}`).join(", ")}
                      </span>
                    </span>
                    <span className="tabular-nums">{money(o.totalPence)}</span>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>

        <Card className="h-fit">
          <h2 className="text-lg">Contact details</h2>
          <div className="mt-3">
            <ActionForm action={updateCustomerAction} submitLabel="Save">
              <input type="hidden" name="customerId" value={c.id} />
              <div className="grid grid-cols-2 gap-3">
                <label className="block">
                  <Label>First name</Label>
                  <Input name="firstName" defaultValue={c.firstName} required />
                </label>
                <label className="block">
                  <Label>Last name</Label>
                  <Input name="lastName" defaultValue={c.lastName} required />
                </label>
              </div>
              <label className="block">
                <Label>Email</Label>
                <Input name="email" type="email" defaultValue={c.email} required />
              </label>
              <label className="block">
                <Label>Phone</Label>
                <Input name="phone" defaultValue={c.phone ?? ""} />
              </label>
              <label className="block">
                <Label hint="staff only">Notes</Label>
                <textarea
                  name="notes"
                  rows={5}
                  defaultValue={c.notes ?? ""}
                  placeholder="e.g. prefers Long Lake, brings own bait, always books with the same group"
                  className="w-full rounded-xl border border-line bg-surface px-3 py-2 text-sm outline-none focus:border-brand focus:ring-2 focus:ring-brand/20"
                />
              </label>
            </ActionForm>
          </div>
          <div className="mt-4 flex flex-wrap gap-3 border-t border-line pt-4 text-sm">
            <a href={`mailto:${c.email}`} className="font-semibold text-brand underline">
              Email
            </a>
            {c.phone && (
              <a href={`tel:${c.phone.replace(/\s/g, "")}`} className="font-semibold text-brand underline">
                Call
              </a>
            )}
          </div>
        </Card>
      </div>
    </>
  );
}
