import Link from "@/components/link";
import { requireUser } from "@/lib/auth/session";
import { dateShort } from "@/lib/format";
import { defaultSeasonYear } from "@/lib/pricing/season";
import { seasonsList, weekBoard } from "@/lib/queries";
import { CapacityBar, EmptyState, Pill } from "@/components/badges";
import { Card, cx, PageHeader } from "@/components/ui";

export default async function WeeksPage({ searchParams }: PageProps<"/weeks">) {
  const user = await requireUser(["admin", "staff", "bailiff"]);
  const seasons = await seasonsList();
  if (!seasons.length)
    return (
      <>
        <PageHeader title="Week board" />
        <EmptyState>
          No seasons yet.{" "}
          {user.role === "admin" && (
            <Link href="/settings/seasons" className="text-brand underline">
              Create one in Settings
            </Link>
          )}
        </EmptyState>
      </>
    );

  const sp = await searchParams;
  const thisYear = Number(
    new Date()
      .toLocaleDateString("en-CA", { timeZone: "Europe/London" })
      .slice(0, 4),
  );
  const requested = Number(sp.year);
  const year = seasons.some((s) => s.year === requested)
    ? requested
    : defaultSeasonYear(seasons.map((s) => s.year), thisYear)!;
  const board = (await weekBoard(year))!;
  const today = new Date().toLocaleDateString("en-CA", {
    timeZone: "Europe/London",
  });

  return (
    <>
      <PageHeader
        title={`Week board · ${year}`}
        intro="Every Saturday-to-Saturday week with places used. Click a week for its bookings, waitlist and manifest."
        actions={
          <div className="flex flex-wrap items-center gap-3">
            {user.role !== "bailiff" && (
              <Link
                href="/bookings/new"
                className="rounded-[var(--radius-pill)] bg-brand px-4 py-2 text-sm font-semibold text-white hover:bg-brand-dark"
              >
                + New booking
              </Link>
            )}
            <nav className="flex gap-1">
              {seasons
                .slice()
                .sort((a, b) => a.year - b.year)
                .map((s) => (
                  <Link
                    key={s.year}
                    href={`/weeks?year=${s.year}`}
                    className={cx(
                      "rounded-lg px-3 py-1.5 text-sm font-semibold",
                      s.year === year
                        ? "bg-brand text-white"
                        : "bg-surface hover:bg-canvas",
                    )}
                  >
                    {s.year}
                  </Link>
                ))}
            </nav>
          </div>
        }
      />

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {board.rows.map(({ week: w, left, bookings, enquiries, waitlist }) => {
          const t = left.totals;
          const drawUsed = t.drawAnglers + t.elfAnglers + t.elfExclusiveAnglers;
          const drawCap = t.elfExclusiveCount
            ? t.elfExclusiveAnglers + left.drawCapacity
            : board.settings.drawPool;
          const past = w.arrivalDate < today;
          return (
            <Link
              key={w.arrivalDate}
              href={`/weeks/${w.arrivalDate}`}
              className="group"
            >
              <Card
                className={cx(
                  "h-full p-4 transition group-hover:border-brand",
                  (!w.open || past) && "opacity-60",
                )}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="font-bold">Sat {dateShort(w.arrivalDate)}</p>
                    <p className="text-xs text-muted">
                      {w.packageType === "full_package"
                        ? "Coach & ferry"
                        : "Self drive"}
                    </p>
                  </div>
                  <div className="flex flex-wrap justify-end gap-1">
                    {!w.open && (
                      <Pill className="bg-canvas text-muted">Closed</Pill>
                    )}
                    {enquiries > 0 && (
                      <Pill className="bg-accent/10 text-accent">
                        {enquiries} enq
                      </Pill>
                    )}
                    {waitlist > 0 && (
                      <Pill className="bg-warn/10 text-warn">
                        {waitlist} waitlist
                      </Pill>
                    )}
                  </div>
                </div>
                <div className="mt-3 space-y-2">
                  <CapacityBar
                    compact
                    label="Draw"
                    used={drawUsed}
                    capacity={drawCap}
                    exclusive={
                      t.elfExclusiveCount
                        ? `Elf excl. (${t.elfExclusiveAnglers})`
                        : t.elfAnglers
                          ? `Elf ${t.elfAnglers}`
                          : null
                    }
                  />
                  <CapacityBar
                    compact
                    label="Bay"
                    used={
                      t.bayExclusiveCount ? board.settings.bay : t.bayAnglers
                    }
                    capacity={board.settings.bay}
                    exclusive={
                      t.bayExclusiveCount
                        ? `Exclusive (${t.bayExclusiveAnglers})`
                        : null
                    }
                  />
                </div>
                <p className="mt-3 text-xs text-muted">
                  {t.totalAnglers} anglers · {bookings} booking
                  {bookings === 1 ? "" : "s"}
                  {w.notes && (
                    <span className="block truncate italic">{w.notes}</span>
                  )}
                </p>
              </Card>
            </Link>
          );
        })}
      </div>
    </>
  );
}
