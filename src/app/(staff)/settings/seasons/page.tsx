import Link from "@/components/link";
import { asc, count, desc, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireUser } from "@/lib/auth/session";
import { createSeason } from "@/lib/settings/actions";
import { ActionForm } from "@/components/action-form";
import { Card, Input, Label, PageHeader } from "@/components/ui";

function fmt(iso: string) {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}

export default async function SeasonsPage() {
  await requireUser(["admin"]);
  const seasons = await db().select().from(schema.seasons).orderBy(desc(schema.seasons.year));
  const openCounts = await db()
    .select({ year: schema.tripWeeks.seasonYear, n: count() })
    .from(schema.tripWeeks)
    .where(eq(schema.tripWeeks.open, true))
    .groupBy(schema.tripWeeks.seasonYear)
    .orderBy(asc(schema.tripWeeks.seasonYear));
  const openByYear = new Map(openCounts.map((r) => [r.year, r.n]));

  return (
    <>
      <PageHeader
        title="Seasons & weeks"
        intro={
          <>
            <Link href="/settings" className="text-brand underline">
              Settings
            </Link>{" "}
            / Seasons
          </>
        }
      />

      <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
        <div className="space-y-3">
          {seasons.length === 0 && (
            <Card>
              <p className="text-sm text-muted">No seasons yet. Create the first one using the form.</p>
            </Card>
          )}
          {seasons.map((s) => (
            <Link key={s.year} href={`/settings/seasons/${s.year}`} className="block">
              <Card className="flex flex-wrap items-center justify-between gap-3 transition hover:border-brand">
                <div>
                  <h2 className="text-xl text-brand">{s.year} season</h2>
                  <p className="text-sm text-muted">
                    {fmt(s.firstSaturday)} – {fmt(s.lastSaturday)} · {openByYear.get(s.year) ?? 0} open weeks
                  </p>
                </div>
                <span
                  className={`rounded-full px-3 py-1 text-xs font-semibold ${
                    s.publicBookingOpen ? "bg-ok/10 text-ok" : "bg-canvas text-muted"
                  }`}
                >
                  {s.publicBookingOpen ? "Website enquiries open" : "Not yet on website"}
                </span>
              </Card>
            </Link>
          ))}
        </div>

        <Card>
          <h2 className="text-lg">Create a season</h2>
          <p className="mt-1 text-sm text-muted">
            Creates every Saturday between the two dates. The package is set from the month (coach in Apr, May, Aug and Sep;
            self drive in Jun, Jul and Oct). Rules and prices are copied from the previous season.
          </p>
          <div className="mt-4">
            <ActionForm action={createSeason} submitLabel="Create season">
              <label className="block">
                <Label>First arrival Saturday</Label>
                <Input type="date" name="firstSaturday" required />
              </label>
              <label className="block">
                <Label>Last arrival Saturday</Label>
                <Input type="date" name="lastSaturday" required />
              </label>
            </ActionForm>
          </div>
        </Card>
      </div>
    </>
  );
}
