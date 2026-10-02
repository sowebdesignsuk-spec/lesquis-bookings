import { and, desc, eq, gte, like } from "drizzle-orm";
import Link from "@/components/link";
import { db, schema } from "@/db";
import { requireUser } from "@/lib/auth/session";
import { sendMetaTestEventAction, saveMetaSettingsAction } from "@/lib/tracking/actions";
import { type Attribution, getMetaSettings, isFromMeta } from "@/lib/tracking/meta";
import { ActionForm } from "@/components/action-form";
import { Card, Input, Label, Notice, PageHeader } from "@/components/ui";

const daysAgo = (n: number) => new Date(Date.now() - n * 864e5);

const when = (d: Date) =>
  d.toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/London" });

export default async function FacebookSettingsPage() {
  await requireUser(["admin"]);
  const database = db();
  const settings = await getMetaSettings(database);
  const since = daysAgo(30);
  const [recent, enquiries] = await Promise.all([
    database
      .select()
      .from(schema.activity)
      .where(like(schema.activity.action, "tracking.%"))
      .orderBy(desc(schema.activity.createdAt))
      .limit(8),
    database
      .select({ attribution: schema.enquiries.attribution })
      .from(schema.enquiries)
      .where(and(eq(schema.enquiries.source, "website"), gte(schema.enquiries.createdAt, since))),
  ]);
  const fromMeta = enquiries.filter((e) => isFromMeta(e.attribution as Attribution | null)).length;
  const status = !settings ? "Not set up" : !settings.enabled ? "Off" : settings.testEventCode ? "On (test mode)" : "On";

  return (
    <>
      <PageHeader
        title="Facebook tracking"
        intro={
          <>
            <Link href="/settings" className="text-brand underline">Settings</Link> / Facebook tracking
          </>
        }
      />

      <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
        <div className="space-y-6">
          {settings?.enabled && settings.testEventCode && (
            <Notice tone="error">
              Test mode is on: events only appear under <strong>Test events</strong> in Meta and don&apos;t count towards your
              ads. Clear the test event code when you&apos;ve finished testing.
            </Notice>
          )}
          <Card>
            <ActionForm action={saveMetaSettingsAction} submitLabel="Save Facebook settings">
              <h2 className="text-lg">Meta Pixel &amp; Conversions API</h2>
              <p className="-mt-2 text-sm text-muted">
                From <strong>Meta Events Manager</strong>: choose your dataset (pixel), then <strong>Settings</strong>.
              </p>
              <label className="block">
                <Label hint="the long number under the dataset name">Pixel (dataset) ID</Label>
                <Input name="pixelId" defaultValue={settings?.pixelId ?? ""} inputMode="numeric" placeholder="e.g. 123456789012345" required />
              </label>
              <label className="block">
                <Label hint={settings?.accessToken ? "saved, leave blank to keep it" : "Settings → Conversions API → Generate access token"}>
                  Conversions API access token
                </Label>
                <Input
                  name="accessToken"
                  type="password"
                  autoComplete="off"
                  placeholder={settings?.accessToken ? `•••••••• ending ${settings.accessToken.slice(-4)}` : "Paste the token"}
                />
              </label>
              <label className="block">
                <Label hint="optional, only while testing">Test event code</Label>
                <Input name="testEventCode" defaultValue={settings?.testEventCode ?? ""} placeholder="e.g. TEST12345" />
              </label>
              <label className="flex items-start gap-3 rounded-xl border border-line p-3 text-sm">
                <input type="checkbox" name="enabled" defaultChecked={settings?.enabled ?? false} className="mt-1 accent-[var(--lq-blue)]" />
                <span>
                  <span className="font-semibold">Send enquiries and bookings to Facebook</span>
                  <span className="block text-muted">
                    A &ldquo;Lead&rdquo; when someone enquires on the website, and a &ldquo;Purchase&rdquo; when that booking is
                    confirmed.
                  </span>
                </span>
              </label>
            </ActionForm>
          </Card>

          <Card>
            <h2 className="text-lg">Send a test event</h2>
            <p className="mt-1 text-sm text-muted">
              Add a test event code above and save, then send one. It should appear in Events Manager → Test events within a
              minute.
            </p>
            <div className="mt-3">
              <ActionForm action={sendMetaTestEventAction} submitLabel="Send test event" variant="secondary" inline>
                <span />
              </ActionForm>
            </div>
          </Card>

          <Card>
            <h2 className="text-lg">Recent activity</h2>
            {recent.length === 0 ? (
              <p className="mt-1 text-sm text-muted">Nothing sent yet.</p>
            ) : (
              <ul className="mt-2 divide-y divide-line text-sm">
                {recent.map((a) => {
                  const d = (a.details ?? {}) as { event?: string; error?: string };
                  const ok = a.action === "tracking.meta_sent";
                  const href = a.bookingId ? `/bookings/${a.bookingId}` : a.enquiryId ? `/enquiries/${a.enquiryId}` : null;
                  return (
                    <li key={a.id} className="flex flex-wrap items-baseline justify-between gap-2 py-2">
                      <span>
                        <span className={ok ? "font-semibold text-ink" : "font-semibold text-[#b3321f]"}>
                          {d.event ?? "Event"} {ok ? "sent" : "failed"}
                        </span>
                        {href && (
                          <>
                            {" · "}
                            <Link href={href} className="text-brand underline">
                              {a.bookingId ? "booking" : "enquiry"}
                            </Link>
                          </>
                        )}
                        {!ok && d.error && <span className="block text-muted">{d.error}</span>}
                      </span>
                      <span className="text-muted">{when(a.createdAt)}</span>
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>
        </div>

        <div className="space-y-6">
          <Card className="h-fit">
            <p className="text-sm text-muted">Status</p>
            <p className="text-xl font-bold">{status}</p>
            <p className="mt-3 text-sm text-muted">Website enquiries from Facebook or Instagram, last 30 days</p>
            <p className="text-xl font-bold">
              {fromMeta} <span className="text-sm font-normal text-muted">of {enquiries.length}</span>
            </p>
          </Card>
          <Card className="h-fit">
            <h2 className="text-base">How it works</h2>
            <ul className="mt-2 list-disc space-y-1.5 pl-5 text-sm">
              <li>Every website enquiry records where the visitor came from: the Facebook ad click, campaign and UTM tags. You&apos;ll see it on the enquiry.</li>
              <li>
                Meta gets a <strong>Lead</strong> for each enquiry, sent from our server so ad blockers can&apos;t stop it. If
                lesquis.com has the Meta Pixel, the browser sends the same Lead too, and Meta counts it once.
              </li>
              <li>When a booking from a website enquiry is confirmed, Meta gets a <strong>Purchase</strong> with the holiday value, so you can see which ads bring in bookings, not just enquiries.</li>
              <li>Email and phone are scrambled (hashed) before they leave, as Meta requires. The widget tells visitors this.</li>
            </ul>
          </Card>
        </div>
      </div>
    </>
  );
}
