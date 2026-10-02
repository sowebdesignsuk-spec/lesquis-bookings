/**
 * Automatic follow-ups, run once a day by the daily job. Each one is switched on or off in
 * Settings → Automatic emails, and each email is sent at most once (checked against the
 * email log), so running the job twice never doubles up.
 */
import { and, asc, eq, gt, gte, inArray, isNotNull, lte, sql } from "drizzle-orm";
import { type Database, schema } from "@/db";
import type { AutomationSettings } from "@/lib/automations/settings";
import { todayIso } from "@/lib/bookings/service";
import { deliver, sendPaymentRequest } from "@/lib/email/booking-emails";
import { partyNamesReminderEmail, postTripEmail } from "@/lib/email/templates";
import { dateLong } from "@/lib/format";
import { appUrl } from "@/lib/payments/stripe";
import { namesCloseOn } from "@/lib/portal/service";
import { createRebookOffer } from "@/lib/rebook/service";

const SYSTEM = { id: null, label: "system" };

const addDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

async function sentSince(db: Database, bookingId: string, template: string, since?: Date) {
  const [{ n }] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(schema.emailLog)
    .where(
      and(
        eq(schema.emailLog.bookingId, bookingId),
        eq(schema.emailLog.template, template),
        since ? gte(schema.emailLog.createdAt, since) : undefined,
      ),
    );
  return n > 0;
}

/**
 * The day before a provisional hold runs out, remind the customer — but only if we've
 * already asked them for the deposit, and they haven't told us they've sent a transfer.
 */
export async function sendHoldReminders(db: Database, now: Date = new Date()) {
  const soon = new Date(now.getTime() + 30 * 3600_000);
  const candidates = await db
    .select({ id: schema.bookings.id, reference: schema.bookings.reference, holdExpiresAt: schema.bookings.holdExpiresAt })
    .from(schema.bookings)
    .where(
      and(
        eq(schema.bookings.status, "provisional"),
        isNotNull(schema.bookings.holdExpiresAt),
        gt(schema.bookings.holdExpiresAt, now),
        lte(schema.bookings.holdExpiresAt, soon),
      ),
    );
  let sent = 0;
  for (const b of candidates) {
    const requests = await db
      .select()
      .from(schema.paymentRequests)
      .where(and(eq(schema.paymentRequests.bookingId, b.id), eq(schema.paymentRequests.status, "open")));
    const deposit = requests.find((r) => r.kind === "deposit");
    if (!deposit || requests.some((r) => r.transferReportedAt)) continue;
    // One reminder per hold (a hold that's extended can get another one later).
    if (await sentSince(db, b.id, "hold_reminder", new Date(now.getTime() - 40 * 3600_000))) continue;
    try {
      const r = await sendPaymentRequest(db, b.id, "deposit", SYSTEM, { email: true, template: "hold_reminder", reminder: true });
      if (r.sent) sent++;
    } catch (e) {
      console.error(`[jobs] hold reminder failed for ${b.reference}`, e);
    }
  }
  return sent;
}

/** Remind confirmed customers to add missing party names before they lock. */
export async function sendPartyNamesReminders(db: Database, settings: AutomationSettings, now: Date = new Date()) {
  const today = todayIso(now);
  // Window: from N days before arrival until names lock, so a missed day still sends.
  const from = addDays(today, 8);
  const to = addDays(today, settings.partyNamesDays);
  const rows = await db
    .select({
      booking: schema.bookings,
      customer: schema.customers,
      missing: sql<number>`(select count(*)::int from ${schema.passengers} p where p.booking_id = ${schema.bookings.id} and p.full_name is null)`,
    })
    .from(schema.bookings)
    .innerJoin(schema.customers, eq(schema.bookings.customerId, schema.customers.id))
    .where(
      and(
        inArray(schema.bookings.status, ["confirmed", "paid_in_full"]),
        gte(schema.bookings.arrivalDate, from),
        lte(schema.bookings.arrivalDate, to),
      ),
    );
  let sent = 0;
  for (const { booking: b, customer: c, missing } of rows) {
    if (!missing || (await sentSince(db, b.id, "party_names_reminder"))) continue;
    const mail = partyNamesReminderEmail({
      firstName: c.firstName,
      reference: b.reference,
      arrival: dateLong(b.arrivalDate),
      missing,
      lockDate: dateLong(namesCloseOn(b.arrivalDate)),
      link: `${appUrl()}/my`,
    });
    const r = await deliver(db, b.id, "party_names_reminder", { to: c.email, ...mail }, SYSTEM);
    if (r.sent) sent++;
  }
  return sent;
}

/** Paid-in-full trips that have finished become "Completed". */
export async function completeFinishedTrips(db: Database, now: Date = new Date()) {
  const today = todayIso(now);
  const done = await db
    .update(schema.bookings)
    .set({ status: "completed" })
    .where(and(eq(schema.bookings.status, "paid_in_full"), lte(schema.bookings.arrivalDate, addDays(today, -7))))
    .returning({ id: schema.bookings.id });
  if (done.length)
    await db.insert(schema.activity).values(
      done.map((b) => ({ action: "booking.status_changed", bookingId: b.id, actorLabel: "system", details: { from: "paid_in_full", to: "completed" } })),
    );
  return done.length;
}

/** After the trip: thank you, review link and "same week next year?". */
export async function sendPostTripEmails(db: Database, settings: AutomationSettings, now: Date = new Date()) {
  const today = todayIso(now);
  // Trips that ended 1–14 days ago (so a missed day still sends; older trips are left alone).
  const rows = await db
    .select({ booking: schema.bookings, customer: schema.customers })
    .from(schema.bookings)
    .innerJoin(schema.customers, eq(schema.bookings.customerId, schema.customers.id))
    .where(
      and(
        inArray(schema.bookings.status, ["confirmed", "paid_in_full", "completed"]),
        lte(schema.bookings.arrivalDate, addDays(today, -8)),
        gte(schema.bookings.arrivalDate, addDays(today, -21)),
      ),
    )
    .orderBy(asc(schema.bookings.arrivalDate));
  let sent = 0;
  for (const { booking: b, customer: c } of rows) {
    if (await sentSince(db, b.id, "post_trip")) continue;
    let rebook: { link: string; arrival: string } | null = null;
    if (settings.postTripRebook) {
      const offer = await createRebookOffer(db, b.id);
      if (offer.token) rebook = { link: `${appUrl()}/rebook/${offer.token}`, arrival: dateLong(offer.arrivalDate) };
    }
    const mail = postTripEmail({ firstName: c.firstName, reviewUrl: settings.reviewUrl, rebook });
    const r = await deliver(db, b.id, "post_trip", { to: c.email, ...mail }, SYSTEM);
    if (r.sent) sent++;
  }
  return sent;
}
