import Link from "@/components/link";
import { requireUser } from "@/lib/auth/session";
import { dateLong, dateShort, dateTime, money, relative } from "@/lib/format";
import { seasonsList, todayData } from "@/lib/queries";
import { BookingStatusBadge, EmptyState } from "@/components/badges";
import { Card, Notice, PageHeader } from "@/components/ui";

function Stat({ href, label, value, tone }: { href: string; label: string; value: number; tone?: "alert" }) {
  return (
    <Link href={href} className="group">
      <Card className="h-full p-4 transition group-hover:border-brand">
        <p className="text-xs font-semibold uppercase tracking-wide text-muted">{label}</p>
        <p className={`mt-1 text-3xl font-extrabold tabular-nums ${tone === "alert" && value > 0 ? "text-accent" : "text-ink"}`}>{value}</p>
      </Card>
    </Link>
  );
}

export default async function TodayPage({ searchParams }: PageProps<"/">) {
  const user = await requireUser();
  const { denied } = await searchParams;
  const greeting = user.name ? `Hello, ${user.name.split(" ")[0]}` : "Hello";
  const now = new Date();

  if (user.role === "bailiff") {
    const seasons = await seasonsList();
    return (
      <>
        <PageHeader title={greeting} intro="Open the week board to see who's arriving." />
        {denied && <Notice tone="error">You don&apos;t have permission to open that page.</Notice>}
        <Link href="/weeks" className="font-semibold text-brand underline">
          Week board{seasons[0] ? ` · ${seasons[0].year}` : ""}
        </Link>
      </>
    );
  }

  const d = await todayData(user.id);
  const seasons = await seasonsList();

  return (
    <>
      <PageHeader title={greeting} intro="Here's what needs doing today." />
      {denied && (
        <div className="mb-6">
          <Notice tone="error">You don&apos;t have permission to open that page.</Notice>
        </div>
      )}
      {user.role === "admin" && seasons.length === 0 && (
        <div className="mb-6">
          <Notice>
            Start by creating a season in{" "}
            <Link href="/settings/seasons" className="font-semibold text-brand underline">
              Settings → Seasons & weeks
            </Link>
            .
          </Notice>
        </div>
      )}

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-7">
        <Stat href="/enquiries?f=unassigned" label="New, unassigned" value={d.counts.newUnassigned} tone="alert" />
        <Stat href="/enquiries?f=mine" label="My enquiries" value={d.counts.mine} />
        <Stat href="/enquiries?f=open" label="Overdue follow-ups" value={d.counts.overdueFollowUps} tone="alert" />
        <Stat href="/bookings?status=provisional" label="Holds ending ≤12h" value={d.holds.length} tone="alert" />
        <Stat href="/bookings?status=confirmed" label="Balances due ≤14d" value={d.balances.length} tone="alert" />
        <Stat href="#requests" label="Customer requests" value={d.requests.length} tone="alert" />
        <Stat href="#transfers" label="Transfers to check" value={d.transfers.length} tone="alert" />
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <Card>
          <div className="flex items-baseline justify-between">
            <h2 className="text-lg">New enquiries</h2>
            <Link href="/enquiries?f=unassigned" className="text-sm font-semibold text-brand hover:underline">
              All →
            </Link>
          </div>
          <p className="text-xs text-muted">The website promises a reply within 24 hours.</p>
          {d.newEnquiries.length === 0 ? (
            <div className="mt-3">
              <EmptyState>All caught up.</EmptyState>
            </div>
          ) : (
            <ul className="mt-3 divide-y divide-line">
              {d.newEnquiries.map((e) => {
                const late = now.getTime() - e.createdAt.getTime() > 24 * 3600_000;
                return (
                  <li key={e.id}>
                    <Link href={`/enquiries/${e.id}`} className="flex items-center justify-between gap-3 py-2.5 hover:text-brand">
                      <span>
                        <span className="font-semibold">
                          {e.firstName} {e.lastName}
                        </span>
                        <span className="block text-xs text-muted">
                          {e.arrivalDate ? `Sat ${dateShort(e.arrivalDate)}` : "No date"} · {e.anglers} anglers
                        </span>
                      </span>
                      <span className={`text-xs ${late ? "font-bold text-accent" : "text-muted"}`}>{relative(e.createdAt, now)}</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>

        <Card>
          <h2 className="text-lg">Holds ending soon</h2>
          <p className="text-xs text-muted">Provisional bookings waiting for a deposit. Expired holds have released their places.</p>
          {d.holds.length === 0 ? (
            <div className="mt-3">
              <EmptyState>No holds ending in the next 12 hours.</EmptyState>
            </div>
          ) : (
            <ul className="mt-3 divide-y divide-line">
              {d.holds.map(({ booking: b, customer: c, status }) => (
                <li key={b.id}>
                  <Link href={`/bookings/${b.id}`} className="flex items-center justify-between gap-3 py-2.5 hover:text-brand">
                    <span>
                      <span className="font-semibold">{b.reference}</span> · {c.firstName} {c.lastName}
                      <span className="block text-xs text-muted">
                        Sat {dateShort(b.arrivalDate)} · {b.holdExpiresAt ? `${dateTime(b.holdExpiresAt)} (${relative(b.holdExpiresAt, now)})` : ""}
                      </span>
                    </span>
                    <BookingStatusBadge status={status} />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card>
          <h2 className="text-lg">Balances due</h2>
          <p className="text-xs text-muted">Confirmed bookings with the balance due in the next 14 days or overdue.</p>
          {d.balances.length === 0 ? (
            <div className="mt-3">
              <EmptyState>Nothing due.</EmptyState>
            </div>
          ) : (
            <ul className="mt-3 divide-y divide-line">
              {d.balances.map(({ booking: b, customer: c, paid, overdue }) => (
                <li key={b.id}>
                  <Link href={`/bookings/${b.id}`} className="flex items-center justify-between gap-3 py-2.5 hover:text-brand">
                    <span>
                      <span className="font-semibold">{b.reference}</span> · {c.firstName} {c.lastName}
                      <span className="block text-xs text-muted">Owes {money(Math.max(0, b.quotedTotalPence - paid))}</span>
                    </span>
                    <span className={`text-xs ${overdue ? "font-bold text-accent" : "text-muted"}`}>
                      {overdue ? "Overdue · " : "Due "}
                      {b.balanceDueOn && dateShort(b.balanceDueOn)}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card id="transfers">
          <h2 className="text-lg">Bank transfers to check</h2>
          <p className="text-xs text-muted">Customers who say they&apos;ve paid. Check the bank, then confirm on the booking.</p>
          {d.transfers.length === 0 ? (
            <div className="mt-3">
              <EmptyState>Nothing waiting.</EmptyState>
            </div>
          ) : (
            <ul className="mt-3 divide-y divide-line">
              {d.transfers.map(({ request: r, booking: b, customer: c }) => (
                <li key={r.id}>
                  <Link href={`/bookings/${b.id}`} className="flex items-center justify-between gap-3 py-2.5 hover:text-brand">
                    <span>
                      <span className="font-mono font-semibold">{b.reference}</span> · {c.firstName} {c.lastName}
                      <span className="block text-xs text-muted">{r.transferReportedAt ? relative(r.transferReportedAt, now) : ""}</span>
                    </span>
                    <strong className="tabular-nums">{money(r.transferReportedPence ?? 0)}</strong>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card id="requests">
          <h2 className="text-lg">Customer requests</h2>
          <p className="text-xs text-muted">Changes customers have asked for in the portal.</p>
          {d.requests.length === 0 ? (
            <div className="mt-3">
              <EmptyState>No open requests.</EmptyState>
            </div>
          ) : (
            <ul className="mt-3 divide-y divide-line">
              {d.requests.map(({ request: r, reference, bookingId }) => (
                <li key={r.id}>
                  <Link href={`/bookings/${bookingId}`} className="block py-2.5 hover:text-brand">
                    <span className="font-semibold">{reference}</span>
                    <span className="block truncate text-sm text-muted">{r.message}</span>
                    <span className="text-xs text-muted">{relative(r.createdAt, now)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card>
          <h2 className="text-lg">Next arrival</h2>
          {d.nextWeek ? (
            <p className="mt-2 text-sm">
              <Link href={`/weeks/${d.nextWeek}`} className="font-semibold text-brand underline">
                {dateLong(d.nextWeek)}
              </Link>{" "}
              — open the week for the manifest and CSV.
            </p>
          ) : (
            <p className="mt-2 text-sm text-muted">No upcoming open weeks.</p>
          )}
        </Card>
      </div>
    </>
  );
}
