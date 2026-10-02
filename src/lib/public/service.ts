/** Database side of the public website widget. */
import { and, count, eq, gt, gte, inArray, sql } from "drizzle-orm";
import { type Database, schema } from "@/db";
import { allocationsByWeek, capacityFromSeason, todayIso } from "@/lib/bookings/service";
import { sendEmail } from "@/lib/email/send";
import { enquiryReceivedEmail } from "@/lib/email/templates";
import { createEnquiry } from "@/lib/enquiries/service";
import { dateLong, plural } from "@/lib/format";
import type { Attribution } from "@/lib/tracking/meta";
import { buildPublicCalendar, type PublicCalendar, type PublicRequest } from "./calendar";

export async function getPublicCalendar(db: Database, request: PublicRequest, now: Date = new Date()): Promise<PublicCalendar> {
  const today = todayIso(now);
  const seasons = await db.select().from(schema.seasons).where(eq(schema.seasons.publicBookingOpen, true));
  if (!seasons.length) return { partyValid: true, weeks: [], estimates: {} };
  const years = seasons.map((s) => s.year);
  const [weeks, prices] = await Promise.all([
    db
      .select()
      .from(schema.tripWeeks)
      .where(and(inArray(schema.tripWeeks.seasonYear, years), gt(schema.tripWeeks.arrivalDate, today))),
    db.select().from(schema.prices).where(inArray(schema.prices.seasonYear, years)),
  ]);
  const lastDate = seasons.reduce((max, s) => (s.lastSaturday > max ? s.lastSaturday : max), today);
  const allocations = await allocationsByWeek(db, today, lastDate, now);

  return buildPublicCalendar({
    request,
    today,
    allocations,
    weeks: weeks.map((w) => ({ arrivalDate: w.arrivalDate, packageType: w.packageType, open: w.open, seasonYear: w.seasonYear })),
    seasons: seasons.map((s) => ({
      year: s.year,
      publicBookingOpen: s.publicBookingOpen,
      capacity: capacityFromSeason(s),
      deposit: { perAnglerPence: s.depositPerAnglerPence, perNonAnglerPence: s.depositPerNonAnglerPence },
      prices: prices.filter((p) => p.seasonYear === s.year).map((p) => ({ ...p, seasonYear: s.year })),
    })),
  });
}

export interface WebsiteEnquiryInput extends PublicRequest {
  arrivalDate: string;
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  message?: string;
  idempotencyKey: string;
  attribution?: Attribution | null;
}

export type SubmitResult =
  | { ok: true; waitlist: boolean; enquiryId: string; created: boolean; estimatePence: number | null }
  | { ok: false; error: string };

/** Maximum website enquiries from one email address per hour. */
const PER_EMAIL_PER_HOUR = 3;

export async function submitWebsiteEnquiry(db: Database, input: WebsiteEnquiryInput, now: Date = new Date()): Promise<SubmitResult> {
  const email = input.email.trim().toLowerCase();

  // Same browser retrying the same submission → treat as success, no duplicate.
  const [dupe] = await db
    .select({ id: schema.enquiries.id, waitlist: schema.enquiries.waitlistRequested })
    .from(schema.enquiries)
    .where(eq(schema.enquiries.idempotencyKey, input.idempotencyKey));
  if (dupe) return { ok: true, waitlist: dupe.waitlist, enquiryId: dupe.id, created: false, estimatePence: null };

  const hourAgo = new Date(now.getTime() - 3600_000);
  const [{ n }] = await db
    .select({ n: count() })
    .from(schema.enquiries)
    .where(and(sql`lower(${schema.enquiries.email}) = ${email}`, gte(schema.enquiries.createdAt, hourAgo)));
  if (n >= PER_EMAIL_PER_HOUR)
    return { ok: false, error: "We've already received several enquiries from this email address. We'll be in touch soon." };

  // Re-check the week on the server: never trust what the browser says.
  const calendar = await getPublicCalendar(db, input, now);
  if (!calendar.partyValid) return { ok: false, error: calendar.partyMessage ?? "Please check your party details." };
  const week = calendar.weeks.find((w) => w.date === input.arrivalDate);
  if (!week) return { ok: false, error: "That week isn't open for enquiries. Please choose another Saturday." };
  const waitlist = !week.bookable;

  const estimate = calendar.estimates[`${input.arrivalDate.slice(0, 4)}:${week.packageType}`];
  const { id: enquiryId, duplicate } = await createEnquiry(
    db,
    {
      source: "website",
      firstName: input.firstName,
      lastName: input.lastName,
      email,
      phone: input.phone,
      arrivalDate: input.arrivalDate,
      lakePreference: input.lake,
      anglers: input.anglers,
      nonAnglers: input.nonAnglers,
      message: input.message,
      shownBookable: week.bookable,
      waitlistRequested: waitlist,
      idempotencyKey: input.idempotencyKey,
      attribution: (input.attribution ?? null) as Record<string, string> | null,
    },
    { id: null, label: "website" },
  );
  const result = { ok: true as const, waitlist, enquiryId, created: !duplicate, estimatePence: estimate?.totalPence ?? null };
  if (duplicate) return result;

  // Acknowledgement email (best effort — the enquiry is saved either way).
  const party =
    plural(input.anglers, "angler") + (input.nonAnglers ? ` and ${plural(input.nonAnglers, "non-angler")}` : "");
  const mail = enquiryReceivedEmail({ firstName: input.firstName, arrival: dateLong(input.arrivalDate), party, waitlist });
  try {
    const sent = await sendEmail({ to: email, ...mail });
    if (sent.ok) {
      await db.insert(schema.emailLog).values({
        enquiryId,
        toEmail: email,
        template: "enquiry_received",
        subject: mail.subject,
        providerMessageId: sent.id ?? null,
      });
    }
  } catch (e) {
    console.error("[enquiry] acknowledgement email failed", e);
  }
  return result;
}
