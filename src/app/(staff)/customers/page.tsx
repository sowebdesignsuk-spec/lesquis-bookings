import Link from "@/components/link";
import { db } from "@/db";
import { requireUser } from "@/lib/auth/session";
import { type CustomerFilter, listCustomers } from "@/lib/customers/service";
import { dateShort, money } from "@/lib/format";
import { EmptyState, Pill } from "@/components/badges";
import { Card, cx, Input, PageHeader } from "@/components/ui";

const FILTERS: Array<{ key: CustomerFilter; label: string }> = [
  { key: "all", label: "All" },
  { key: "upcoming", label: "Upcoming trip" },
  { key: "returning", label: "Returning (2+ trips)" },
  { key: "no_bookings", label: "No bookings" },
];

export default async function CustomersPage({ searchParams }: PageProps<"/customers">) {
  await requireUser(["admin", "staff"]);
  const sp = await searchParams;
  const q = typeof sp.q === "string" ? sp.q : "";
  const filter = (FILTERS.find((f) => f.key === sp.filter)?.key ?? "all") as CustomerFilter;
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Europe/London" });
  const rows = await listCustomers(db(), { q, filter, today });
  const href = (f: CustomerFilter) => `/customers?${new URLSearchParams({ ...(q ? { q } : {}), ...(f !== "all" ? { filter: f } : {}) })}`;

  return (
    <>
      <PageHeader title="Customers" intro="Everyone who has booked or enquired. Search by name, email, phone, booking reference or anyone in their party." />
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1">
          {FILTERS.map((f) => (
            <Link
              key={f.key}
              href={href(f.key)}
              className={cx("rounded-lg px-3 py-1.5 text-sm font-semibold", filter === f.key ? "bg-brand text-white" : "bg-surface text-ink hover:bg-canvas")}
            >
              {f.label}
            </Link>
          ))}
        </div>
        <form className="flex gap-2">
          {filter !== "all" && <input type="hidden" name="filter" value={filter} />}
          <Input name="q" defaultValue={q} placeholder="Search customers…" className="w-full! sm:w-80!" autoFocus={!!q} />
          <button className="rounded-[var(--radius-pill)] bg-brand px-4 py-2 text-sm font-semibold text-white hover:bg-brand-dark">Search</button>
        </form>
      </div>

      <Card className="p-0">
        {rows.length === 0 ? (
          <div className="p-6">
            <EmptyState>{q ? `No customers match “${q}”.` : "No customers yet."}</EmptyState>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-sm">
              <thead>
                <tr className="border-b border-line text-left text-xs uppercase tracking-wide text-muted">
                  <th className="px-5 py-3">Customer</th>
                  <th className="px-3 py-3">Contact</th>
                  <th className="px-3 py-3">Next trip</th>
                  <th className="px-3 py-3">Last trip</th>
                  <th className="px-3 py-3 text-right">Trips</th>
                  <th className="px-5 py-3 text-right">Booked value</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {rows.map(({ customer: c, trips, bookings, nextArrival, lastArrival, valuePence }) => (
                  <tr key={c.id} className="group hover:bg-canvas/60">
                    <td className="px-5 py-3">
                      <Link href={`/customers/${c.id}`} className="font-semibold text-brand group-hover:underline">
                        {c.firstName} {c.lastName}
                      </Link>
                      {trips >= 2 && <Pill className="ml-2 bg-ok/10 text-ok">Returning</Pill>}
                    </td>
                    <td className="px-3 py-3 text-muted">
                      <span className="block">{c.email}</span>
                      {c.phone && <span className="block text-xs">{c.phone}</span>}
                    </td>
                    <td className="px-3 py-3">{nextArrival ? <span className="font-semibold">Sat {dateShort(nextArrival)}</span> : <span className="text-muted">—</span>}</td>
                    <td className="px-3 py-3 text-muted">{lastArrival ? `Sat ${dateShort(lastArrival)}` : "—"}</td>
                    <td className="px-3 py-3 text-right tabular-nums">
                      {trips}
                      {bookings > trips && <span className="text-xs text-muted"> (+{bookings - trips} on hold)</span>}
                    </td>
                    <td className="px-5 py-3 text-right tabular-nums">{valuePence ? money(valuePence) : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      {rows.length >= 300 && <p className="mt-2 text-xs text-muted">Showing the first 300 — search to narrow it down.</p>}
    </>
  );
}
