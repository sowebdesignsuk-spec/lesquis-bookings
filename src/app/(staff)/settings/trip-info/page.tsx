import Link from "@/components/link";
import { db } from "@/db";
import { requireUser } from "@/lib/auth/session";
import { tripInfo } from "@/lib/portal/service";
import { PACKAGE_LABELS } from "@/lib/pricing/season";
import { saveTripInfoAction } from "@/lib/settings/actions";
import { ActionForm } from "@/components/action-form";
import { Card, PageHeader } from "@/components/ui";

export default async function TripInfoSettingsPage() {
  await requireUser(["admin"]);
  const [full, self] = await Promise.all([tripInfo(db(), "full_package"), tripInfo(db(), "self_drive")]);
  return (
    <>
      <PageHeader
        title="Trip information"
        intro={
          <>
            <Link href="/settings" className="text-brand underline">Settings</Link> / Trip information — shown to customers in their
            online booking. Leave a blank line between paragraphs.
          </>
        }
      />
      <div className="grid gap-6 lg:grid-cols-2">
        {(
          [
            ["full_package", full],
            ["self_drive", self],
          ] as const
        ).map(([pkg, body]) => (
          <Card key={pkg}>
            <h2 className="text-lg">{PACKAGE_LABELS[pkg]}</h2>
            <div className="mt-3">
              <ActionForm action={saveTripInfoAction} submitLabel="Save">
                <input type="hidden" name="packageType" value={pkg} />
                <textarea
                  name="body"
                  rows={16}
                  defaultValue={body}
                  className="w-full rounded-xl border border-line bg-surface px-3 py-2 text-sm leading-relaxed outline-none focus:border-brand focus:ring-2 focus:ring-brand/20"
                />
              </ActionForm>
            </div>
          </Card>
        ))}
      </div>
    </>
  );
}
