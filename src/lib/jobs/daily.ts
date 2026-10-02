/**
 * Daily housekeeping, run by Vercel Cron (see vercel.json → /api/cron/daily).
 * Each job is safe to run more than once.
 */
import { and, eq, inArray, isNotNull, lt, sql } from "drizzle-orm";
import { type Database, schema } from "@/db";
import { paymentTotals, todayIso } from "@/lib/bookings/service";
import { sendPaymentRequest } from "@/lib/email/booking-emails";

const SYSTEM = { id: null, label: "system" };

/**
 * Mark provisional bookings whose hold has passed as expired. (Availability already
 * ignores them from the moment the deadline passes; this makes the status explicit.)
 */
export async function expireHolds(db: Database, now: Date = new Date()) {
  const expired = await db
    .update(schema.bookings)
    .set({ status: "expired" })
    .where(and(eq(schema.bookings.status, "provisional"), isNotNull(schema.bookings.holdExpiresAt), lt(schema.bookings.holdExpiresAt, now)))
    .returning({ id: schema.bookings.id, reference: schema.bookings.reference });
  if (expired.length)
    await db.insert(schema.activity).values(
      expired.map((b) => ({ action: "booking.expired", bookingId: b.id, actorLabel: SYSTEM.label, details: { reference: b.reference } })),
    );
  return expired.length;
}

/** Days from `today` to `due` (both ISO dates). */
export function daysUntil(today: string, due: string): number {
  return Math.round((Date.parse(`${due}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);
}

/** Reminder points, in days before the balance due date. */
export const REMINDER_DAYS = [14, 3] as const;

export function reminderDue(today: string, balanceDueOn: string | null): number | null {
  if (!balanceDueOn) return null;
  const d = daysUntil(today, balanceDueOn);
  return (REMINDER_DAYS as readonly number[]).includes(d) ? d : null;
}

/**
 * Email confirmed customers who still owe a balance, 14 and 3 days before it's due.
 * Each reminder is sent at most once per booking (checked against the email log).
 */
export async function sendBalanceReminders(db: Database, now: Date = new Date()) {
  if (!process.env.RESEND_API_KEY && process.env.NODE_ENV === "production") return { sent: 0, skipped: "email not configured" };
  const today = todayIso(now);
  const candidates = await db
    .select()
    .from(schema.bookings)
    .where(and(inArray(schema.bookings.status, ["confirmed"]), isNotNull(schema.bookings.balanceDueOn)));

  let sent = 0;
  for (const b of candidates) {
    const days = reminderDue(today, b.balanceDueOn);
    if (days === null) continue;
    const template = `balance_reminder_${days}d`;
    const [{ n }] = await db
      .select({ n: sql<number>`count(*)::int` })
      .from(schema.emailLog)
      .where(and(eq(schema.emailLog.bookingId, b.id), eq(schema.emailLog.template, template)));
    if (n > 0) continue;
    const { paidPence } = await paymentTotals(db, b.id);
    if (b.quotedTotalPence - paidPence <= 0) continue;
    try {
      const r = await sendPaymentRequest(db, b.id, "balance", SYSTEM, { email: true, template });
      if (r.sent) sent++;
    } catch (e) {
      console.error(`[cron] reminder failed for ${b.reference}`, e);
    }
  }
  return { sent };
}

/** Runs one step; a failure is logged and reported without stopping the other steps. */
async function step<T>(name: string, fn: () => Promise<T>): Promise<T | { error: string }> {
  try {
    return await fn();
  } catch (e) {
    console.error(`[cron] ${name} failed`, e);
    return { error: (e as Error).message };
  }
}

export async function runDailyJobs(db: Database, now: Date = new Date()) {
  const { getAutomationSettings } = await import("@/lib/automations/settings");
  const { completeFinishedTrips, sendHoldReminders, sendPartyNamesReminders, sendPostTripEmails } = await import("./followups");
  const { sendStaffDigest } = await import("./digest");
  const settings = await getAutomationSettings(db);
  const emailReady = !!process.env.RESEND_API_KEY || process.env.NODE_ENV !== "production";
  const skip = { skipped: "off or email not configured" } as const;

  const expired = await step("expire holds", () => expireHolds(db, now));
  const completed = await step("complete trips", () => completeFinishedTrips(db, now));
  const holdReminders = settings.holdReminder && emailReady ? await step("hold reminders", () => sendHoldReminders(db, now)) : skip;
  const reminders = settings.balanceReminders ? await step("balance reminders", () => sendBalanceReminders(db, now)) : skip;
  const partyNames =
    settings.partyNamesReminder && emailReady ? await step("party names", () => sendPartyNamesReminders(db, settings, now)) : skip;
  const postTrip = settings.postTrip && emailReady ? await step("post-trip", () => sendPostTripEmails(db, settings, now)) : skip;
  const digest = settings.staffDigest && emailReady ? await step("staff digest", () => sendStaffDigest(db, now)) : skip;
  return { expired, completed, holdReminders, reminders, partyNames, postTrip, digest };
}
