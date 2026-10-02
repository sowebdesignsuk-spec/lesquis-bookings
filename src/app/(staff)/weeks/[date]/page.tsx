import Link from "@/components/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth/session";
import { BOOKING_TYPE_LABELS, dateLong, dateShort, LAKE_PREFERENCE_LABELS, money, plural } from "@/lib/format";
import { departureDate, PACKAGE_LABELS } from "@/lib/pricing/season";
import { weekDetail } from "@/lib/queries";
import { db } from "@/db";
import { swimsForWeek } from "@/lib/draw/service";
import { BookingStatusBadge, CapacityBar, EmptyState, EnquiryStatusBadge, Pill } from "@/components/badges";
import { Card, PageHeader } from "@/components/ui";

const GROUPS = [
  { key: "draw", label: "Draw — Old & Long (and any Elf swims not booked)" },
  { key: "elf", label: "Elf — guaranteed swims (shared)" },
  { key: "elf_exclusive", label: "Elf — exclusive" },
  { key: "bay", label: "Bay" },
  { key: "bay_exclusive", label: "Bay — exclusive" },
] as const;

export default async function WeekPage({ params }: PageProps<"/weeks/[date]">) {
  const user = await requireUser(["admin", "staff", "bailiff"]);
  const { date } = await params;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) notFound();
  const data = await weekDetail(date);
  if (!data) notFound();
  const { week, settings, left, bookings, passengers, enquiries } = data;
  const swimOf = await swimsForWeek(db(), date);
  const t = left.totals;
  const active = bookings.filter((b) => !["cancelled", "expired"].includes(b.status));
  const inactive = bookings.filter((b) => ["cancelled", "expired"].includes(b.status));
  const nonAnglers = passengers.filter((p) => p.role === "non_angler").length;

  return (
    <>
      <PageHeader
        title={`${dateLong(date)} → ${dateShort(departureDate(date))}`}
        intro={
          <>
            <Link href={`/weeks?year=${date.slice(0, 4)}`} className="text-brand underline">Week board</Link> ·{" "}
            {PACKAGE_LABELS[week.packageType]}
            {!week.open && <strong className="text-accent"> · Closed</strong>}
            {week.notes && <> · {week.notes}</>}
          </>
        }
        actions={
          <div className="flex flex-wrap gap-2">
            {user.role !== "bailiff" && week.open && (
              <Link
                href={`/bookings/new?week=${date}`}
                className="rounded-[var(--radius-pill)] bg-brand px-4 py-2 text-sm font-semibold text-white hover:bg-brand-dark"
              >
                + Add booking
              </Link>
            )}
            <Link
              href={`/weeks/${date}/draw`}
              className="rounded-[var(--radius-pill)] bg-accent px-4 py-2 text-sm font-semibold text-white hover:opacity-90"
            >
              Swim draw
            </Link>
            <Link
              href={`/bait?week=${date}`}
              className="rounded-[var(--radius-pill)] border border-line bg-surface px-4 py-2 text-sm font-semibold hover:bg-canvas"
            >
              Bait prep
            </Link>
            <a
              href={`/weeks/${date}/manifest.csv`}
              className="rounded-[var(--radius-pill)] border border-line bg-surface px-4 py-2 text-sm font-semibold hover:bg-canvas"
            >
              ⬇ Manifest CSV
            </a>
          </div>
        }
      />

      <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
        <div className="space-y-6">
          <Card>
            <div className="grid gap-4 sm:grid-cols-2">
              <CapacityBar
                label="Draw (Old / Long / Elf)"
                used={t.drawAnglers + t.elfAnglers + t.elfExclusiveAnglers}
                capacity={t.elfExclusiveCount ? t.elfExclusiveAnglers + left.drawCapacity : settings.drawPool}
                exclusive={
                  t.elfExclusiveCount
                    ? `Elf exclusive (${t.elfExclusiveAnglers})`
                    : t.elfAnglers
                      ? `${t.elfAnglers} booked on Elf`
                      : null
                }
              />
              <CapacityBar
                label="Bay"
                used={t.bayExclusiveCount ? settings.bay : t.bayAnglers}
                capacity={settings.bay}
                exclusive={t.bayExclusiveCount ? `Exclusive (${t.bayExclusiveAnglers})` : null}
              />
            </div>
            <p className="mt-3 text-sm text-muted">
              {plural(t.totalAnglers, "angler")} and {plural(nonAnglers, "non-angler")} on {plural(active.length, "active booking")}.{" "}
              {left.draw} draw place{left.draw === 1 ? "" : "s"}, {left.elf} Elf swim{left.elf === 1 ? "" : "s"} and {left.bay} Bay place
              {left.bay === 1 ? "" : "s"} left.
              {left.elfExclusiveAvailable ? " Elf exclusive still possible." : ""}
              {left.bayExclusiveAvailable ? " Bay exclusive still possible." : ""}
            </p>
          </Card>

          <Card>
            <h2 className="text-lg">Manifest</h2>
            {active.length === 0 ? (
              <div className="mt-3">
                <EmptyState>No active bookings this week.</EmptyState>
              </div>
            ) : (
              <div className="mt-3 space-y-5">
                {GROUPS.map((g) => {
                  const inGroup = active.filter((b) => b.booking.bookingType === g.key);
                  if (!inGroup.length) return null;
                  return (
                    <section key={g.key}>
                      <h3 className="text-sm font-bold text-brand">{g.label}</h3>
                      <div className="mt-2 space-y-3">
                        {inGroup.map(({ booking: b, customer: c, status }) => (
                          <div key={b.id} className="rounded-xl border border-line p-3">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <Link href={`/bookings/${b.id}`} className="font-bold text-brand hover:underline">
                                {b.reference}
                              </Link>
                              <span className="flex items-center gap-2 text-xs text-muted">
                                {c.firstName} {c.lastName}
                                {c.phone && ` · ${c.phone}`}
                                <BookingStatusBadge status={status} />
                              </span>
                            </div>
                            <ul className="mt-2 grid gap-1 text-sm sm:grid-cols-2">
                              {passengers
                                .filter((p) => p.bookingId === b.id)
                                .map((p) => (
                                  <li key={p.id} className="flex items-center gap-2">
                                    <span className={p.fullName ? "" : "italic text-muted"}>{p.fullName ?? "Name TBC"}</span>
                                    {p.isLead && <Pill className="bg-brand/10 text-brand">Lead</Pill>}
                                    {swimOf.get(p.id)?.swim && <Pill className="bg-accent/10 text-accent">{swimOf.get(p.id)!.swim}</Pill>}
                                    {p.role === "non_angler" && <Pill className="bg-canvas text-muted">Non-angler</Pill>}
                                  </li>
                                ))}
                            </ul>
                            {user.role !== "bailiff" && (
                              <p className="mt-2 text-xs text-muted">
                                Total {money(b.quotedTotalPence)}
                                {b.balanceDueOn && ` · balance due ${dateShort(b.balanceDueOn)}`}
                              </p>
                            )}
                          </div>
                        ))}
                      </div>
                    </section>
                  );
                })}
              </div>
            )}
          </Card>

          {inactive.length > 0 && (
            <Card>
              <h2 className="text-base">Cancelled and expired</h2>
              <ul className="mt-2 space-y-1 text-sm">
                {inactive.map(({ booking: b, customer: c, status }) => (
                  <li key={b.id} className="flex items-center justify-between gap-2">
                    <span>
                      <Link href={`/bookings/${b.id}`} className="text-brand underline">{b.reference}</Link> · {c.firstName} {c.lastName} ·{" "}
                      {BOOKING_TYPE_LABELS[b.bookingType]}
                    </span>
                    <BookingStatusBadge status={status} />
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>

        <Card>
          <h2 className="text-lg">Enquiries & waitlist</h2>
          <p className="mt-1 text-xs text-muted">Open enquiries for this week. Waitlist entries don&apos;t hold places.</p>
          {enquiries.length === 0 ? (
            <p className="mt-3 text-sm text-muted">None.</p>
          ) : (
            <ul className="mt-3 space-y-2">
              {enquiries.map((e) => (
                <li key={e.id}>
                  <Link href={`/enquiries/${e.id}`} className="block rounded-xl border border-line p-3 hover:border-brand">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold">
                        {e.firstName} {e.lastName}
                      </span>
                      <EnquiryStatusBadge status={e.status} />
                    </div>
                    <p className="mt-1 text-xs text-muted">
                      {e.anglers} anglers{e.nonAnglers ? ` + ${e.nonAnglers}` : ""} · {LAKE_PREFERENCE_LABELS[e.lakePreference]}
                    </p>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </>
  );
}
