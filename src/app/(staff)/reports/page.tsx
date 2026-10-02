import Link from "@/components/link";
import { db } from "@/db";
import { requireUser } from "@/lib/auth/session";
import { dateShort, money } from "@/lib/format";
import { defaultSeasonYear } from "@/lib/pricing/season";
import { seasonsList } from "@/lib/queries";
import { seasonReport, type SourceRow } from "@/lib/reports/service";
import { EmptyState, Pill } from "@/components/badges";
import { Card, cx, PageHeader } from "@/components/ui";

const pct = (n: number, d: number) => (d ? `${Math.round((n / d) * 100)}%` : "—");

function Stat({ label, value, sub }: { label: string; value: string; sub?: React.ReactNode }) {
  return (
    <Card className="p-5">
      <p className="text-sm text-muted">{label}</p>
      <p className="mt-1 font-[family-name:var(--font-display)] text-2xl font-extrabold tabular-nums">{value}</p>
      {sub && <p className="mt-1 text-xs text-muted">{sub}</p>}
    </Card>
  );
}

function SourceTable({ rows }: { rows: SourceRow[] }) {
  const fb = rows.filter((r) => r.group === "facebook");
  const fbTotal = fb.reduce(
    (t, r) => ({ enquiries: t.enquiries + r.enquiries, booked: t.booked + r.booked, valuePence: t.valuePence + r.valuePence }),
    { enquiries: 0, booked: 0, valuePence: 0 },
  );
  const total = rows.reduce(
    (t, r) => ({ enquiries: t.enquiries + r.enquiries, booked: t.booked + r.booked, valuePence: t.valuePence + r.valuePence }),
    { enquiries: 0, booked: 0, valuePence: 0 },
  );
  return (
    <div className="mt-3 overflow-x-auto">
      <table className="w-full min-w-[560px] text-sm">
        <thead>
          <tr className="border-b border-line text-left text-xs uppercase tracking-wide text-muted">
            <th className="py-2 font-semibold">Source</th>
            <th className="py-2 text-right font-semibold">Enquiries</th>
            <th className="py-2 text-right font-semibold">Booked</th>
            <th className="py-2 text-right font-semibold">Conversion</th>
            <th className="py-2 text-right font-semibold">Booking value</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {fb.length > 1 && (
            <tr className="bg-[#e7f0ff]/60 font-semibold">
              <td className="py-2 pl-2 text-[#1d4fbf]">All Facebook &amp; Instagram</td>
              <td className="py-2 text-right tabular-nums">{fbTotal.enquiries}</td>
              <td className="py-2 text-right tabular-nums">{fbTotal.booked}</td>
              <td className="py-2 text-right tabular-nums">{pct(fbTotal.booked, fbTotal.enquiries)}</td>
              <td className="py-2 pr-2 text-right tabular-nums">{money(fbTotal.valuePence)}</td>
            </tr>
          )}
          {rows.map((r) => (
            <tr key={r.label}>
              <td className={cx("py-2", r.group === "facebook" && fb.length > 1 && "pl-5")}>
                {r.group === "facebook" && <span className="mr-2 inline-block size-2 rounded-full bg-[#1d4fbf] align-middle" />}
                {r.label}
              </td>
              <td className="py-2 text-right tabular-nums">{r.group === "direct" ? "—" : r.enquiries}</td>
              <td className="py-2 text-right tabular-nums">{r.booked}</td>
              <td className="py-2 text-right tabular-nums">{r.group === "direct" ? "—" : pct(r.booked, r.enquiries)}</td>
              <td className="py-2 text-right tabular-nums">{money(r.valuePence)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className="border-t-2 border-line font-bold">
            <td className="py-2">Total</td>
            <td className="py-2 text-right tabular-nums">{total.enquiries}</td>
            <td className="py-2 text-right tabular-nums">{total.booked}</td>
            <td className="py-2 text-right tabular-nums">—</td>
            <td className="py-2 text-right tabular-nums">{money(total.valuePence)}</td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

export default async function ReportsPage({ searchParams }: PageProps<"/reports">) {
  await requireUser(["admin", "staff"]);
  const seasons = await seasonsList();
  const { year: yearParam } = await searchParams;
  const thisYear = Number(new Date().toLocaleDateString("en-CA", { timeZone: "Europe/London" }).slice(0, 4));
  const defaultYear = defaultSeasonYear(seasons.map((s) => s.year), thisYear);
  const year = Number(yearParam) || defaultYear;
  const report = year ? await seasonReport(db(), year) : null;
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Europe/London" });

  return (
    <>
      <PageHeader
        title="Reports"
        intro="How the season is filling, the money, and where your bookings come from."
        actions={
          <div className="flex gap-1">
            {[...seasons].reverse().map((s) => (
              <Link
                key={s.year}
                href={`/reports?year=${s.year}`}
                className={cx(
                  "rounded-lg px-3 py-1.5 text-sm font-semibold",
                  s.year === year ? "bg-brand text-white" : "bg-surface text-ink hover:bg-canvas",
                )}
              >
                {s.year}
              </Link>
            ))}
          </div>
        }
      />
      {!report ? (
        <EmptyState>Create a season in Settings to see reports.</EmptyState>
      ) : (
        <div className="space-y-6">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Stat
              label="Season occupancy"
              value={pct(report.occupancy.anglersBooked, report.occupancy.anglerCapacity)}
              sub={`${report.occupancy.anglersBooked} of ${report.occupancy.anglerCapacity} angler places · ${report.occupancy.fullWeeks} full week${report.occupancy.fullWeeks === 1 ? "" : "s"}`}
            />
            <Stat
              label="Booked (confirmed)"
              value={money(report.money.bookedValue)}
              sub={report.money.onHoldValue ? `+ ${money(report.money.onHoldValue)} on provisional hold` : "Nothing on hold"}
            />
            <Stat label="Money received" value={money(report.money.received)} sub={`${money(report.money.outstanding)} still to come in`} />
            <Stat
              label="Overdue balances"
              value={money(report.money.overdue)}
              sub={report.money.overdueList.length ? `${report.money.overdueList.length} booking${report.money.overdueList.length === 1 ? "" : "s"}` : "None overdue"}
            />
          </div>

          <Card>
            <h2 className="text-lg">Where bookings come from</h2>
            <p className="mt-1 text-sm text-muted">
              Enquiries for {year} arrivals, and how many became confirmed bookings. Facebook rows use the ad campaign recorded
              when the visitor clicked through.
            </p>
            {report.sources.length ? <SourceTable rows={report.sources} /> : <p className="mt-3 text-sm text-muted">No enquiries for {year} yet.</p>}
          </Card>

          <div className="grid gap-6 lg:grid-cols-[1fr_380px]">
            <Card>
              <h2 className="text-lg">Occupancy by week</h2>
              <p className="mt-1 text-sm text-muted">Anglers booked (confirmed and on hold) out of {report.settings.drawPool + report.settings.bay} per week.</p>
              <ul className="mt-4 space-y-1.5">
                {report.weeks.map(({ week: w, anglers, capacity }) => {
                  const p = Math.min(100, Math.round((anglers / capacity) * 100));
                  return (
                    <li key={w.arrivalDate}>
                      <Link
                        href={`/weeks/${w.arrivalDate}`}
                        className={cx("grid grid-cols-[88px_1fr_56px] items-center gap-3 rounded-lg px-2 py-1 text-sm hover:bg-canvas", (w.arrivalDate < today || !w.open) && "opacity-55")}
                      >
                        <span className="font-semibold">Sat {dateShort(w.arrivalDate)}</span>
                        <span className="h-2.5 overflow-hidden rounded-full bg-canvas">
                          <span
                            className={cx("block h-full rounded-full", p >= 100 ? "bg-accent" : p >= 75 ? "bg-warn" : "bg-brand")}
                            style={{ width: `${p}%` }}
                          />
                        </span>
                        <span className="text-right tabular-nums text-muted">{w.open ? `${anglers}/${capacity}` : "closed"}</span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </Card>

            <div className="space-y-6">
              <Card>
                <h2 className="text-lg">Rebooking from {report.season.year - 1}</h2>
                {!report.rebooking ? (
                  <p className="mt-1 text-sm text-muted">No {report.season.year - 1} trips in the system to compare with.</p>
                ) : (
                  <>
                    <p className="mt-1 text-sm">
                      <strong className="text-lg">{pct(report.rebooking.rebooked, report.rebooking.customers)}</strong> rebooked ·{" "}
                      {report.rebooking.rebooked} of {report.rebooking.customers} customers
                      {report.rebooking.asked ? `, ${report.rebooking.asked} more asked` : ""}
                    </p>
                    <ul className="mt-3 divide-y divide-line text-sm">
                      {report.rebooking.rows.map((r) => (
                        <li key={r.customerId} className="flex items-center justify-between gap-2 py-2">
                          <Link href={r.href} className="font-semibold text-brand hover:underline">
                            {r.name}
                          </Link>
                          <span className="flex items-center gap-2 text-xs text-muted">
                            {dateShort(r.lastArrival)}
                            <Pill
                              className={
                                r.state === "rebooked" ? "bg-ok/10 text-ok" : r.state === "asked" ? "bg-warn/10 text-warn" : "bg-canvas text-muted"
                              }
                            >
                              {r.state === "rebooked" ? "Rebooked" : r.state === "asked" ? "Asked" : "Not yet"}
                            </Pill>
                          </span>
                        </li>
                      ))}
                    </ul>
                  </>
                )}
              </Card>

              <Card>
                <h2 className="text-lg">Overdue balances</h2>
                {report.money.overdueList.length === 0 ? (
                  <p className="mt-1 text-sm text-muted">None.</p>
                ) : (
                  <ul className="mt-2 divide-y divide-line text-sm">
                    {report.money.overdueList.map((o) => (
                      <li key={o.id} className="flex justify-between gap-2 py-2">
                        <Link href={`/bookings/${o.id}`} className="font-semibold text-brand hover:underline">
                          {o.reference} · {o.name}
                        </Link>
                        <span className="tabular-nums">
                          {money(o.owedPence)} <span className="text-xs text-muted">due {dateShort(o.dueOn)}</span>
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </Card>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
