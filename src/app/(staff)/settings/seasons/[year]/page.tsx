import Link from "@/components/link";
import { notFound } from "next/navigation";
import { asc, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireUser } from "@/lib/auth/session";
import { updatePrices, updateSeasonRules, updateWeek } from "@/lib/settings/actions";
import { penceToPounds } from "@/lib/settings/season-setup";
import { departureDate, PACKAGE_LABELS } from "@/lib/pricing/season";
import { ActionForm } from "@/components/action-form";
import { Card, Input, Label, Notice, PageHeader, Select } from "@/components/ui";

function fmt(iso: string) {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  });
}

function NumberField({ name, label, value, hint }: { name: string; label: string; value: number; hint?: string }) {
  return (
    <label className="block">
      <Label hint={hint}>{label}</Label>
      <Input type="number" name={name} defaultValue={value} min={0} required />
    </label>
  );
}

function MoneyField({ name, label, value, hint, optional }: { name: string; label: string; value: number | null; hint?: string; optional?: boolean }) {
  return (
    <label className="block">
      <Label hint={hint}>{label}</Label>
      <div className="relative">
        <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-muted">£</span>
        <Input name={name} inputMode="decimal" defaultValue={penceToPounds(value)} required={!optional} className="pl-7" />
      </div>
    </label>
  );
}

export default async function SeasonPage({ params, searchParams }: PageProps<"/settings/seasons/[year]">) {
  await requireUser(["admin"]);
  const year = Number((await params).year);
  const { created } = await searchParams;
  if (!Number.isInteger(year)) notFound();

  const [season] = await db().select().from(schema.seasons).where(eq(schema.seasons.year, year));
  if (!season) notFound();
  const [weeks, prices] = await Promise.all([
    db().select().from(schema.tripWeeks).where(eq(schema.tripWeeks.seasonYear, year)).orderBy(asc(schema.tripWeeks.arrivalDate)),
    db().select().from(schema.prices).where(eq(schema.prices.seasonYear, year)),
  ]);
  const price = (pkg: "full_package" | "self_drive") => prices.find((p) => p.packageType === pkg);
  const openWeeks = weeks.filter((w) => w.open).length;

  return (
    <>
      <PageHeader
        title={`${year} season`}
        intro={
          <>
            <Link href="/settings" className="text-brand underline">Settings</Link> /{" "}
            <Link href="/settings/seasons" className="text-brand underline">Seasons</Link> / {year}
          </>
        }
      />
      {created && (
        <div className="mb-6">
          <Notice tone="ok">
            Season created with {weeks.length} weeks. Please check the rules, prices and weeks below. Prices were copied from
            lesquis.com and still need Les Quis to confirm them.
          </Notice>
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <h2 className="text-lg">Capacity & booking rules</h2>
          <p className="mt-1 text-sm text-muted">Used for every capacity check and the website&apos;s bookable / not available answer.</p>
          <div className="mt-4">
            <ActionForm action={updateSeasonRules} submitLabel="Save rules">
              <input type="hidden" name="year" value={year} />
              <div className="grid grid-cols-2 gap-3">
                <NumberField name="drawPool" label="Draw pool" hint="Old/Long/Elf" value={season.drawPool} />
                <NumberField name="oldLongSwims" label="Old + Long swims" value={season.oldLongSwims} />
                <NumberField name="elfSwims" label="Elf swims" hint="max Elf exclusive" value={season.elfSwims} />
                <NumberField name="elfExclusiveMin" label="Elf exclusive min" value={season.elfExclusiveMin} />
                <NumberField name="bay" label="Bay anglers" value={season.bay} />
                <div />
                <NumberField name="bayExclusiveMin" label="Bay exclusive min" value={season.bayExclusiveMin} />
                <NumberField name="bayExclusiveMax" label="Bay exclusive max" value={season.bayExclusiveMax} />
              </div>
              <hr className="border-line" />
              <div className="grid grid-cols-2 gap-3">
                <MoneyField name="depositPerAngler" label="Deposit per angler" value={season.depositPerAnglerPence} />
                <MoneyField name="depositPerNonAngler" label="Deposit per non-angler" value={season.depositPerNonAnglerPence} />
                <NumberField name="balanceWeeksBefore" label="Balance due" hint="weeks before" value={season.balanceWeeksBefore} />
                <NumberField name="holdHours" label="Provisional hold" hint="hours" value={season.holdHours} />
              </div>
              <label className="flex items-start gap-3 rounded-xl bg-canvas p-3 text-sm">
                <input type="checkbox" name="publicBookingOpen" defaultChecked={season.publicBookingOpen} className="mt-1 accent-[var(--lq-blue)]" />
                <span>
                  <span className="font-semibold">Show this season on the website widget</span>
                  <span className="block text-muted">Leave off until weeks and prices are confirmed.</span>
                </span>
              </label>
            </ActionForm>
          </div>
        </Card>

        <Card>
          <h2 className="text-lg">Prices per person</h2>
          <p className="mt-1 text-sm text-muted">The Elf price applies to Elf exclusive groups only. Leave food blank where it&apos;s included in the package.</p>
          <div className="mt-4">
            <ActionForm action={updatePrices} submitLabel="Save prices">
              <input type="hidden" name="year" value={year} />
              {(["full_package", "self_drive"] as const).map((pkg) => {
                const p = price(pkg);
                return (
                  <fieldset key={pkg} className="rounded-xl border border-line p-3">
                    <legend className="px-1 text-sm font-bold text-brand">{PACKAGE_LABELS[pkg]}</legend>
                    <div className="grid grid-cols-2 gap-3">
                      <MoneyField name={`${pkg}.angler`} label="Angler" hint="Old/Long/Bay/draw" value={p?.anglerPence ?? null} />
                      <MoneyField
                        name={`${pkg}.elfShared`}
                        label="Angler"
                        hint="Elf (shared) — blank = Elf exclusive price"
                        value={p?.elfAnglerPence ?? null}
                        optional
                      />
                      <MoneyField name={`${pkg}.elf`} label="Angler" hint="Elf exclusive" value={p?.elfExclusiveAnglerPence ?? null} />
                      <MoneyField name={`${pkg}.nonAngler`} label="Non-angler" value={p?.nonAnglerPence ?? null} />
                      <MoneyField name={`${pkg}.food`} label="Food package" hint="optional" value={p?.foodPackagePence ?? null} optional />
                    </div>
                  </fieldset>
                );
              })}
            </ActionForm>
          </div>
        </Card>
      </div>

      <Card className="mt-6">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-lg">Weeks</h2>
          <p className="text-sm text-muted">
            {openWeeks} of {weeks.length} open · every trip is Saturday to Saturday
          </p>
        </div>
        <div className="mt-4 divide-y divide-line">
          {weeks.map((w) => (
            <div key={w.arrivalDate} className="grid gap-2 py-3 md:grid-cols-[180px_1fr] md:items-center">
              <div>
                <p className="font-semibold">{fmt(w.arrivalDate)}</p>
                <p className="text-xs text-muted">to {fmt(departureDate(w.arrivalDate))}</p>
              </div>
              <ActionForm action={updateWeek} inline>
                <input type="hidden" name="arrivalDate" value={w.arrivalDate} />
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" name="open" defaultChecked={w.open} className="accent-[var(--lq-blue)]" />
                  Open
                </label>
                <Select name="packageType" defaultValue={w.packageType} className="w-auto!">
                  <option value="full_package">{PACKAGE_LABELS.full_package}</option>
                  <option value="self_drive">{PACKAGE_LABELS.self_drive}</option>
                </Select>
                <Input name="notes" defaultValue={w.notes ?? ""} placeholder="Notes (optional)" className="min-w-40 flex-1" />
              </ActionForm>
            </div>
          ))}
        </div>
      </Card>
    </>
  );
}
