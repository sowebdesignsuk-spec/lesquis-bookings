import { and, desc, inArray } from "drizzle-orm";
import Link from "@/components/link";
import { db, schema } from "@/db";
import { saveAutomationSettingsAction } from "@/lib/automations/actions";
import { getAutomationSettings } from "@/lib/automations/settings";
import { requireUser } from "@/lib/auth/session";
import { ActionForm } from "@/components/action-form";
import { Card, Input, Label, Notice, PageHeader } from "@/components/ui";

const TEMPLATE_LABELS: Record<string, string> = {
  hold_reminder: "Hold ending reminder",
  balance_reminder_14d: "Balance reminder (14 days)",
  balance_reminder_3d: "Balance reminder (3 days)",
  party_names_reminder: "Party names reminder",
  post_trip: "Thank you + rebook",
  staff_digest: "Staff morning summary",
};

const when = (d: Date) =>
  d.toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/London" });

function Toggle({ name, on, title, text }: { name: string; on: boolean; title: string; text: React.ReactNode }) {
  return (
    <label className="flex items-start gap-3 rounded-xl border border-line p-3 text-sm">
      <input type="checkbox" name={name} defaultChecked={on} className="mt-0.5 size-[18px] shrink-0 accent-[var(--lq-blue)]" />
      <span>
        <span className="font-semibold">{title}</span>
        <span className="block text-muted">{text}</span>
      </span>
    </label>
  );
}

export default async function AutomaticEmailsPage() {
  await requireUser(["admin"]);
  const database = db();
  const s = await getAutomationSettings(database);
  const recent = await database
    .select()
    .from(schema.emailLog)
    .where(and(inArray(schema.emailLog.template, Object.keys(TEMPLATE_LABELS))))
    .orderBy(desc(schema.emailLog.createdAt))
    .limit(12);
  const emailReady = !!process.env.RESEND_API_KEY;

  return (
    <>
      <PageHeader
        title="Automatic emails"
        intro={
          <>
            <Link href="/settings" className="text-brand underline">Settings</Link> / Automatic emails
          </>
        }
      />
      {!emailReady && (
        <div className="mb-6">
          <Notice tone="error">Email isn&apos;t connected yet, so none of these will be sent until Resend is set up.</Notice>
        </div>
      )}
      <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
        <Card>
          <ActionForm action={saveAutomationSettingsAction} submitLabel="Save automatic emails">
            <p className="text-sm text-muted">
              These go out each morning at about 7am. Each email is only ever sent once per booking, and every one shows on the
              booking&apos;s history.
            </p>

            <h2 className="pt-2 text-lg">Before the trip</h2>
            <Toggle
              name="holdReminder"
              on={s.holdReminder}
              title="Hold ending reminder"
              text="The day before a provisional hold runs out, if we've sent a deposit link and the customer hasn't told us they've paid. Includes a fresh payment link."
            />
            <Toggle
              name="balanceReminders"
              on={s.balanceReminders}
              title="Balance reminders"
              text="14 and 3 days before the balance is due, with a payment link."
            />
            <div className="rounded-xl border border-line p-3 text-sm">
              <label className="flex items-start gap-3">
                <input type="checkbox" name="partyNamesReminder" defaultChecked={s.partyNamesReminder} className="mt-0.5 size-[18px] shrink-0 accent-[var(--lq-blue)]" />
                <span>
                  <span className="font-semibold">Party names reminder</span>
                  <span className="block text-muted">If any names are still to be confirmed. Names lock 7 days before arrival.</span>
                </span>
              </label>
              <label className="mt-3 flex items-center gap-2 pl-7">
                <span className="text-muted">Send</span>
                <Input name="partyNamesDays" type="number" min={8} max={90} defaultValue={s.partyNamesDays} className="w-20!" />
                <span className="text-muted">days before arrival</span>
              </label>
            </div>

            <h2 className="pt-2 text-lg">After the trip</h2>
            <div className="rounded-xl border border-line p-3 text-sm">
              <label className="flex items-start gap-3">
                <input type="checkbox" name="postTrip" defaultChecked={s.postTrip} className="mt-0.5 size-[18px] shrink-0 accent-[var(--lq-blue)]" />
                <span>
                  <span className="font-semibold">Thank-you email</span>
                  <span className="block text-muted">The day after they go home.</span>
                </span>
              </label>
              <div className="mt-3 space-y-3 pl-7">
                <label className="flex items-start gap-3">
                  <input type="checkbox" name="postTripRebook" defaultChecked={s.postTripRebook} className="mt-0.5 size-[18px] shrink-0 accent-[var(--lq-blue)]" />
                  <span>
                    <span className="font-semibold">Include &ldquo;Same week next year?&rdquo;</span>
                    <span className="block text-muted">
                      A one-click link to ask for the same week next year. It arrives as a returning-customer enquiry; nothing is
                      reserved until you create the booking.
                    </span>
                  </span>
                </label>
                <label className="block">
                  <Label hint="optional, e.g. your Google review link">Review link</Label>
                  <Input name="reviewUrl" defaultValue={s.reviewUrl ?? ""} placeholder="https://g.page/r/…/review" />
                </label>
              </div>
            </div>

            <h2 className="pt-2 text-lg">For staff</h2>
            <Toggle
              name="staffDigest"
              on={s.staffDigest}
              title="Morning summary"
              text="To every admin and staff member: enquiries waiting, holds ending, transfers to check, customer requests, overdue balances and the next arrivals."
            />
          </ActionForm>
        </Card>

        <Card className="h-fit">
          <h2 className="text-base">Recently sent</h2>
          {recent.length === 0 ? (
            <p className="mt-1 text-sm text-muted">Nothing yet.</p>
          ) : (
            <ul className="mt-2 divide-y divide-line text-sm">
              {recent.map((r) => (
                <li key={r.id} className="py-2">
                  <p className="font-semibold">{TEMPLATE_LABELS[r.template] ?? r.template}</p>
                  <p className="text-muted">
                    {r.bookingId ? (
                      <Link href={`/bookings/${r.bookingId}`} className="text-brand underline">
                        {r.toEmail}
                      </Link>
                    ) : (
                      r.toEmail
                    )}{" "}
                    · {when(r.createdAt)}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </>
  );
}
