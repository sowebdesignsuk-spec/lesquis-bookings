import Link from "@/components/link";
import { db } from "@/db";
import { requireUser } from "@/lib/auth/session";
import { checkGa4Action, saveGa4SettingsAction } from "@/lib/tracking/actions";
import { getGa4Settings } from "@/lib/tracking/ga4";
import { ActionForm } from "@/components/action-form";
import { Card, Input, Label, PageHeader } from "@/components/ui";

export default async function GoogleSettingsPage() {
  await requireUser(["admin"]);
  const s = await getGa4Settings(db());
  return (
    <>
      <PageHeader
        title="Google Analytics"
        intro={
          <>
            <Link href="/settings" className="text-brand underline">Settings</Link> / Google Analytics
          </>
        }
      />
      <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
        <div className="space-y-6">
          <Card>
            <ActionForm action={saveGa4SettingsAction} submitLabel="Save Google Analytics settings">
              <h2 className="text-lg">GA4 Measurement Protocol</h2>
              <p className="-mt-2 text-sm text-muted">
                In Google Analytics: <strong>Admin → Data streams →</strong> your lesquis.com stream.
              </p>
              <label className="block">
                <Label hint="top right of the stream page">Measurement ID</Label>
                <Input name="measurementId" defaultValue={s?.measurementId ?? ""} placeholder="G-XXXXXXXXXX" required />
              </label>
              <label className="block">
                <Label hint={s?.apiSecret ? "saved, leave blank to keep it" : "Measurement Protocol API secrets → Create"}>API secret</Label>
                <Input name="apiSecret" type="password" autoComplete="off" placeholder={s?.apiSecret ? `•••••••• ending ${s.apiSecret.slice(-4)}` : "Paste the secret value"} />
              </label>
              <label className="flex items-start gap-3 rounded-xl border border-line p-3 text-sm">
                <input type="checkbox" name="enabled" defaultChecked={s?.enabled ?? false} className="mt-0.5 size-[18px] shrink-0 accent-[var(--lq-blue)]" />
                <span>
                  <span className="font-semibold">Send enquiries and bookings to Google Analytics</span>
                  <span className="block text-muted">
                    &ldquo;generate_lead&rdquo; for each website enquiry and &ldquo;purchase&rdquo; (with the holiday value) when that booking is confirmed.
                  </span>
                </span>
              </label>
            </ActionForm>
          </Card>
          <Card>
            <h2 className="text-lg">Check the connection</h2>
            <p className="mt-1 text-sm text-muted">Sends a test to Google&apos;s validation server. Nothing is recorded in your reports.</p>
            <div className="mt-3">
              <ActionForm action={checkGa4Action} submitLabel="Check with Google" variant="secondary" inline>
                <span />
              </ActionForm>
            </div>
          </Card>
        </div>
        <Card className="h-fit">
          <h2 className="text-base">How it works</h2>
          <ul className="mt-2 list-disc space-y-1.5 pl-5 text-sm">
            <li>The widget picks up the visitor&apos;s Google Analytics ids from lesquis.com, so the events join their visit and the campaign that brought them.</li>
            <li>Events are sent from our server, so ad blockers don&apos;t lose them.</li>
            <li>In GA4, mark <strong>generate_lead</strong> and <strong>purchase</strong> as key events (Admin → Events) to use them in reports and Google Ads.</li>
            <li>
              If lesquis.com already sends its own enquiry event from Google Tag Manager, switch one of them off so leads aren&apos;t counted twice.
            </li>
            <li>Google Ads clicks (gclid) are recorded on each enquiry and show as &ldquo;Google Ads&rdquo; in Reports.</li>
          </ul>
        </Card>
      </div>
    </>
  );
}
