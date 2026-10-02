import { and, eq } from "drizzle-orm";
import type { Pool } from "pg";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { type Database, schema } from "@/db";
import { DEFAULT_AUTOMATIONS, validateAutomationSettings } from "@/lib/automations/settings";
import { createBooking, recordOfflinePayment } from "@/lib/bookings/service";
import { createPaymentRequest, reportBankTransfer } from "@/lib/payments/service";
import { createRebookOffer, loadRebookOffer, requestRebook, sameWeekNextYear } from "@/lib/rebook/service";
import { contact, freshDatabase, party, seedSeason, TEST_DATABASE_URL } from "@/test/db";
import { buildStaffDigest, sendStaffDigest } from "./digest";
import { completeFinishedTrips, sendHoldReminders, sendPartyNamesReminders, sendPostTripEmails } from "./followups";

describe("automatic email settings", () => {
  it("validates timing and tidies the review link", () => {
    const s = validateAutomationSettings({ holdReminder: "on", postTrip: "on", partyNamesDays: "28", reviewUrl: "g.page/r/abc/review" });
    expect(s).toMatchObject({ holdReminder: true, balanceReminders: false, partyNamesDays: 28, reviewUrl: "https://g.page/r/abc/review" });
    expect(() => validateAutomationSettings({ partyNamesDays: "5" })).toThrow(/8 and 90/);
  });

  it("finds the same Saturday next year", () => {
    expect(sameWeekNextYear("2027-05-15")).toBe("2028-05-13");
    expect(new Date("2028-05-13T00:00:00Z").getUTCDay()).toBe(6);
  });
});

const run = TEST_DATABASE_URL ? describe : describe.skip;
const WEEK = "2027-05-15";

run("follow-ups (real Postgres)", () => {
  let db: Database;
  let pool: Pool;
  let actor: { id: string; label: string };

  beforeEach(async () => {
    if (pool) await pool.end();
    ({ db, pool } = await freshDatabase());
    ({ actor } = await seedSeason(db));
  });
  afterAll(async () => pool?.end());

  const book = (now: Date, n = 1, anglers = 2) =>
    createBooking(db, { arrivalDate: WEEK, bookingType: "draw", contact: contact(n), party: party(anglers, 1) }, actor, now);
  const sent = async (template: string) =>
    (await db.select().from(schema.emailLog).where(eq(schema.emailLog.template, template))).length;

  it("reminds the customer the day before a hold ends, once, and not after they report a transfer", async () => {
    const t0 = new Date(); // "once" is checked against the real clock
    const h = (n: number) => new Date(t0.getTime() + n * 3600_000);
    const a = await book(t0, 1);
    const b = await book(t0, 2);
    const c = await book(t0, 3); // no deposit link sent yet → no reminder
    await createPaymentRequest(db, a.id, "deposit", actor);
    const reqB = await createPaymentRequest(db, b.id, "deposit", actor);
    await reportBankTransfer(db, reqB.token, "deposit", t0);

    expect(await sendHoldReminders(db, h(10))).toBe(0); // hold ends in 38h: too early
    expect(await sendHoldReminders(db, h(20))).toBe(1); // ends in 28h
    expect(await sendHoldReminders(db, h(21))).toBe(0); // once
    const [log] = await db.select().from(schema.emailLog).where(eq(schema.emailLog.template, "hold_reminder"));
    expect(log.bookingId).toBe(a.id);
    expect(log.subject).toMatch(/^Reminder: your places are held until/);
    void c;
  });

  it("reminds about missing party names in the window, once", async () => {
    const t0 = new Date("2027-01-10T10:00:00Z");
    const { id } = await book(t0);
    await recordOfflinePayment(db, id, { kind: "deposit", method: "cash", amountPence: 50_000, paidOn: "2027-01-10" }, actor, t0);
    const s = { ...DEFAULT_AUTOMATIONS, partyNamesDays: 21 };
    expect(await sendPartyNamesReminders(db, s, new Date("2027-04-01T06:00:00Z"))).toBe(0); // too early
    expect(await sendPartyNamesReminders(db, s, new Date("2027-04-24T06:00:00Z"))).toBe(1); // 21 days before
    expect(await sendPartyNamesReminders(db, s, new Date("2027-04-25T06:00:00Z"))).toBe(0);
    await db.update(schema.passengers).set({ fullName: "Someone" });
  });

  it("after the trip: marks paid trips completed, sends thanks + rebook link once, and the link creates a returning enquiry", async () => {
    const t0 = new Date("2027-01-10T10:00:00Z");
    const { id } = await book(t0);
    await recordOfflinePayment(db, id, { kind: "deposit", method: "cash", amountPence: 189_000 + 29_500, paidOn: "2027-01-10" }, actor, t0);
    const after = new Date("2027-05-23T06:00:00Z"); // went home Sat 22 May
    expect(await completeFinishedTrips(db, after)).toBe(1);
    const s = { ...DEFAULT_AUTOMATIONS, reviewUrl: "https://g.page/r/x/review" };
    expect(await sendPostTripEmails(db, s, after)).toBe(1);
    expect(await sendPostTripEmails(db, s, new Date("2027-05-24T06:00:00Z"))).toBe(0);
    expect(await sent("post_trip")).toBe(1);

    // The customer clicks the link (we can't read the emailed token, so make a fresh one).
    const offer = await createRebookOffer(db, id);
    const page = (await loadRebookOffer(db, offer.token!))!;
    expect(page).toMatchObject({ arrivalDate: "2028-05-13", party: { anglers: 2, nonAnglers: 1 }, bookable: null, used: false });
    const r = await requestRebook(db, offer.token!, { anglers: 3, nonAnglers: 1, message: "Same swims please" });
    const again = await requestRebook(db, offer.token!, { anglers: 3, nonAnglers: 1 });
    expect(again).toMatchObject({ enquiryId: r.enquiryId, duplicate: true });
    const [e] = await db.select().from(schema.enquiries).where(eq(schema.enquiries.id, r.enquiryId));
    expect(e).toMatchObject({ source: "returning", rebookOfBookingId: id, anglers: 3, arrivalDate: "2028-05-13", lakePreference: "draw" });
    expect((await createRebookOffer(db, id)).alreadyUsed).toBe(true);
  });

  it("the staff digest lists what needs doing and goes once a day to each staff member", async () => {
    const now = new Date();
    const t0 = new Date(now.getTime() - 30 * 3600_000); // hold ends in 18h
    await db.insert(schema.enquiries).values({ firstName: "Old", lastName: "Enquiry", email: "o@example.com", anglers: 2, createdAt: new Date(now.getTime() - 50 * 3600_000) });
    await book(t0);
    const mail = await buildStaffDigest(db, now);
    expect(mail.text).toContain("Enquiries waiting over 24 hours (1)");
    expect(mail.text).toContain("Holds ending in the next 24 hours (1)");
    expect(await sendStaffDigest(db, now)).toBe(1);
    expect(await sendStaffDigest(db, new Date(now.getTime() + 60_000))).toBe(0);
    expect(
      await db.select().from(schema.emailLog).where(and(eq(schema.emailLog.template, "staff_digest"), eq(schema.emailLog.toEmail, "staff@example.com"))),
    ).toHaveLength(1);
  });
});
