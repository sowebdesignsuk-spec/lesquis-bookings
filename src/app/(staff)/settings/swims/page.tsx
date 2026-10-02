import Link from "@/components/link";
import { db } from "@/db";
import { requireUser } from "@/lib/auth/session";
import { saveSwimsAction } from "@/lib/draw/actions";
import { LAKE_NAMES, listSwims, type SwimLake } from "@/lib/draw/service";
import { ActionForm } from "@/components/action-form";
import { Card, Label, PageHeader } from "@/components/ui";

export default async function SwimsSettingsPage() {
  await requireUser(["admin"]);
  const swims = await listSwims(db());
  const lakes: SwimLake[] = ["old", "long", "elf", "bay"];
  return (
    <>
      <PageHeader
        title="Swims"
        intro={
          <>
            <Link href="/settings" className="text-brand underline">Settings</Link> / Swims
          </>
        }
      />
      <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
        <Card>
          <ActionForm action={saveSwimsAction} submitLabel="Save swims">
            <p className="text-sm text-muted">
              One swim per line, in the order you want them listed. These are what the bailiff picks from on the swim draw screen.
              Removing a swim hides it from future draws; past draws keep their record.
            </p>
            <div className="grid gap-4 sm:grid-cols-2">
              {lakes.map((lake) => (
                <label key={lake} className="block">
                  <Label>{LAKE_NAMES[lake]}</Label>
                  <textarea
                    name={lake}
                    rows={Math.max(7, swims.filter((s) => s.lake === lake).length + 1)}
                    defaultValue={swims
                      .filter((s) => s.lake === lake)
                      .map((s) => s.name)
                      .join("\n")}
                    className="w-full rounded-xl border border-line bg-surface px-3 py-2 font-mono text-sm outline-none focus:border-brand focus:ring-2 focus:ring-brand/20"
                  />
                </label>
              ))}
            </div>
          </ActionForm>
        </Card>
        <Card className="h-fit">
          <h2 className="text-base">Lake map</h2>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/lake-map.webp" alt="Map of the lakes with numbered swims" width={550} height={650} className="mt-2 h-auto w-full" />
        </Card>
      </div>
    </>
  );
}
