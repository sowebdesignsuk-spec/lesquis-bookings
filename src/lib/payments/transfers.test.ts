import { eq } from "drizzle-orm";
import type { Pool } from "pg";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { type Database, schema } from "@/db";
import { createBooking } from "@/lib/bookings/service";
import { contact, freshDatabase, party, seedSeason, TEST_DATABASE_URL } from "@/test/db";
import {
  confirmBankTransfer,
  createPaymentRequest,
  dismissBankTransfer,
  loadPaymentRequest,
  reportBankTransfer,
  startCheckout,
  transfersToCheck,
} from "./service";
import { cardAllowed, getPaymentSettings, normaliseSortCode, savePaymentSettings, validateBankDetails } from "./settings";

describe("payment settings", () => {
  it("tidies and validates UK bank details", () => {
    expect(normaliseSortCode("12 34 56")).toBe("12-34-56");
    expect(normaliseSortCode("1234")).toBeNull();
    const ok = validateBankDetails({ accountName: "Les Quis Ltd", bankName: "Barclays", sortCode: "123456", accountNumber: "1234 5678", iban: "gb29 nwbk 6016 1331 9268 19" });
    expect(ok).toMatchObject({ sortCode: "12-34-56", accountNumber: "12345678", iban: "GB29NWBK60161331926819" });
    expect(() => validateBankDetails({ accountName: "X", bankName: "Y", sortCode: "123456", accountNumber: "123" })).toThrow(/8 digits/);
    expect(() => validateBankDetails({ accountName: "", bankName: "Y", sortCode: "123456", accountNumber: "12345678" })).toThrow(/account name/);
  });

  it("offers card for deposits only by default, and never without Stripe", () => {
    expect(cardAllowed("deposits", "deposit", true)).toBe(true);
    expect(cardAllowed("deposits", "full", true)).toBe(false);
    expect(cardAllowed("all", "full", true)).toBe(true);
    expect(cardAllowed("off", "deposit", true)).toBe(false);
    expect(cardAllowed("all", "deposit", false)).toBe(false);
  });
});

const run = TEST_DATABASE_URL ? describe : describe.skip;
const WEEK = "2027-05-15";
const T0 = new Date("2027-01-10T10:00:00Z");

run("bank transfers (real Postgres)", () => {
  let db: Database;
  let pool: Pool;
  let actor: { id: string; label: string };

  beforeEach(async () => {
    if (pool) await pool.end();
    ({ db, pool } = await freshDatabase());
    ({ actor } = await seedSeason(db));
  });
  afterAll(async () => pool?.end());

  const book = async () => {
    const { id } = await createBooking(db, { arrivalDate: WEEK, bookingType: "draw", contact: contact(), party: party(2) }, actor, T0);
    const req = await createPaymentRequest(db, id, "deposit", actor);
    return { id, ...req };
  };
  const booking = async (id: string) => (await db.select().from(schema.bookings).where(eq(schema.bookings.id, id)))[0];

  it("settings are saved and read back", async () => {
    expect((await getPaymentSettings(db)).bank).toBeNull();
    const bank = validateBankDetails({ accountName: "Les Quis Ltd", bankName: "Barclays", sortCode: "12-34-56", accountNumber: "12345678" });
    await savePaymentSettings(db, { bank, cardMode: "off" }, actor);
    expect(await getPaymentSettings(db)).toMatchObject({ bank: { accountNumber: "12345678" }, cardMode: "off" });
  });

  it("a deposit link lets the customer choose the deposit or the full amount", async () => {
    const { token } = await book();
    const data = (await loadPaymentRequest(db, token, T0))!;
    expect(data.choices).toEqual([
      { choice: "deposit", amountPence: 50_000 },
      { choice: "full", amountPence: 189_000 },
    ]);
  });

  it("'I've sent it' records the amount, extends the hold once and shows for staff", async () => {
    const { id, token } = await book();
    const before = (await booking(id)).holdExpiresAt!;
    const r = await reportBankTransfer(db, token, "full", new Date("2027-01-11T10:00:00Z"));
    expect(r.amountPence).toBe(189_000);
    const after = (await booking(id)).holdExpiresAt!;
    expect(after.getTime() - before.getTime()).toBe(48 * 3600_000);
    await reportBankTransfer(db, token, "full", new Date("2027-01-11T11:00:00Z")); // pressed twice
    expect((await booking(id)).holdExpiresAt!.getTime()).toBe(after.getTime()); // not extended again
    const pending = await transfersToCheck(db);
    expect(pending).toHaveLength(1);
    expect(pending[0].request.transferReportedPence).toBe(189_000);
  });

  it("staff confirming the full amount marks the booking paid in full and closes the link", async () => {
    const { id, token, requestId } = await book();
    await reportBankTransfer(db, token, "full", T0);
    const r = await confirmBankTransfer(db, requestId, 189_000, "2027-01-12", actor);
    expect(r.status).toBe("paid_in_full");
    expect(await transfersToCheck(db)).toHaveLength(0);
    expect((await loadPaymentRequest(db, token))?.state).toBe("paid");
    const [p] = await db.select().from(schema.payments).where(eq(schema.payments.bookingId, id));
    expect(p).toMatchObject({ method: "bank_transfer", amountPence: 189_000 });
  });

  it("confirming just the deposit confirms the booking; the link then offers the balance", async () => {
    const { token, requestId } = await book();
    await reportBankTransfer(db, token, "deposit", T0);
    const r = await confirmBankTransfer(db, requestId, 50_000, "2027-01-12", actor);
    expect(r.status).toBe("confirmed");
    const data = (await loadPaymentRequest(db, token))!;
    expect(data.state).toBe("paid"); // deposit link is done
  });

  it("'not received' clears the flag so the customer can report again", async () => {
    const { token, requestId } = await book();
    await reportBankTransfer(db, token, "deposit", T0);
    await dismissBankTransfer(db, requestId, actor);
    expect(await transfersToCheck(db)).toHaveLength(0);
    expect((await loadPaymentRequest(db, token))?.transferReportedAt).toBeNull();
  });

  it("card checkout respects the card setting", async () => {
    const { token } = await book();
    const fake = { checkout: { sessions: { create: async () => ({ id: "cs_1", url: "https://stripe.test/cs_1" }) } } };
    await expect(startCheckout(db, fake, token, "https://app", "full", "deposits")).rejects.toThrow(/bank transfer/);
    expect(await startCheckout(db, fake, token, "https://app", "deposit", "deposits")).toBe("https://stripe.test/cs_1");
    await expect(startCheckout(db, fake, token, "https://app", "deposit", "off")).rejects.toThrow(/bank transfer/);
  });
});
