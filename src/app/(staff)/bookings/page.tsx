import Link from "@/components/link";
import { requireUser } from "@/lib/auth/session";
import { BOOKING_TYPE_LABELS, dateShort, money, STATUS_LABELS } from "@/lib/format";
import { listBookings } from "@/lib/queries";
import { BookingStatusBadge, EmptyState } from "@/components/badges";
import { Card, Input, PageHeader, Select } from "@/components/ui";

export default async function BookingsPage({ searchParams }: PageProps<"/bookings">) {
  await requireUser(["admin", "staff", "bailiff"]);
  const sp = await searchParams;
  const q = typeof sp.q === "string" ? sp.q : "";
  const status = typeof sp.status === "string" ? sp.status : "active";
  const showPast = sp.past === "1";
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Europe/London" });
  const isDate = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);
  const from = isDate(sp.from) ? sp.from : "";
  const to = isDate(sp.to) ? sp.to : "";

  let rows = await listBookings({
    q,
    status: status === "active" ? "all" : status,
    // An explicit "arriving from" date wins; otherwise hide past trips unless asked.
    from: from || (showPast ? undefined : today),
    to: to || undefined,
  });
  if (status === "active") rows = rows.filter((r) => !["cancelled", "expired"].includes(r.status));
  if (status === "expired") rows = rows.filter((r) => r.status === "expired");

  return (
    <>
      <PageHeader title="Bookings" intro="Search by reference, lead contact, email, phone or any passenger's name." />
      <form className="mb-4 flex flex-wrap items-end gap-3">
        <Input name="q" defaultValue={q} placeholder="Search…" className="w-full! sm:w-72!" />
        <Select name="status" defaultValue={status} className="w-auto!">
          <option value="active">Active</option>
          <option value="provisional">Provisional</option>
          <option value="confirmed">Confirmed</option>
          <option value="paid_in_full">Paid in full</option>
          <option value="expired">Hold expired</option>
          <option value="cancelled">Cancelled</option>
          <option value="all">All</option>
        </Select>
        <label className="text-sm">
          <span className="mb-1 block font-semibold">Arriving from</span>
          <Input type="date" name="from" defaultValue={from} className="w-auto!" />
        </label>
        <label className="text-sm">
          <span className="mb-1 block font-semibold">to</span>
          <Input type="date" name="to" defaultValue={to} className="w-auto!" />
        </label>
        <label className="flex items-center gap-2 pb-2 text-sm">
          <input type="checkbox" name="past" value="1" defaultChecked={showPast} className="accent-[var(--lq-blue)]" />
          Include past trips
        </label>
        <button className="rounded-[var(--radius-pill)] border border-line bg-surface px-4 py-2 text-sm font-semibold hover:bg-canvas">
          Search
        </button>
        {(q || from || to || status !== "active" || showPast) && (
          <Link href="/bookings" className="pb-2 text-sm font-semibold text-brand hover:underline">
            Clear filters
          </Link>
        )}
      </form>
      <p className="-mt-2 mb-4 text-sm text-muted">
        {rows.length} booking{rows.length === 1 ? "" : "s"}
        {from || to ? ` arriving ${from ? `from ${dateShort(from)} ${from.slice(0, 4)}` : ""}${to ? ` to ${dateShort(to)} ${to.slice(0, 4)}` : ""}` : ""}
      </p>

      {rows.length === 0 ? (
        <EmptyState>No bookings match.</EmptyState>
      ) : (
        <Card className="overflow-x-auto p-0">
          <table className="w-full min-w-[720px] text-sm">
            <thead className="border-b border-line text-left text-xs uppercase tracking-wide text-muted">
              <tr>
                <th className="px-5 py-3">Reference</th>
                <th className="px-3 py-3">Arrival</th>
                <th className="px-3 py-3">Lead contact</th>
                <th className="px-3 py-3">Type</th>
                <th className="px-3 py-3 text-right">Party</th>
                <th className="px-3 py-3 text-right">Total</th>
                <th className="px-5 py-3">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {rows.map(({ booking: b, customer: c, anglers, nonAnglers, status: s }) => (
                <tr key={b.id} className="hover:bg-canvas">
                  <td className="px-5 py-3">
                    <Link href={`/bookings/${b.id}`} className="font-bold text-brand hover:underline">
                      {b.reference}
                    </Link>
                  </td>
                  <td className="px-3 py-3">Sat {dateShort(b.arrivalDate)}</td>
                  <td className="px-3 py-3">
                    {c.firstName} {c.lastName}
                    <span className="block text-xs text-muted">{c.email}</span>
                  </td>
                  <td className="px-3 py-3">{BOOKING_TYPE_LABELS[b.bookingType]}</td>
                  <td className="px-3 py-3 text-right tabular-nums">
                    {anglers}
                    {nonAnglers ? ` + ${nonAnglers}` : ""}
                  </td>
                  <td className="px-3 py-3 text-right tabular-nums">{money(b.quotedTotalPence)}</td>
                  <td className="px-5 py-3" title={STATUS_LABELS[s]}>
                    <BookingStatusBadge status={s} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
    </>
  );
}
