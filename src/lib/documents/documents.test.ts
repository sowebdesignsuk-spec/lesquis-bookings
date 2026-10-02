import { writeFileSync } from "node:fs";
import { PDFDocument } from "pdf-lib";
import type { Pool } from "pg";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import type { Database } from "@/db";
import { createBooking, recordOfflinePayment } from "@/lib/bookings/service";
import { savePaymentSettings, validateBankDetails } from "@/lib/payments/settings";
import { contact, freshDatabase, seedSeason, TEST_DATABASE_URL } from "@/test/db";
import { renderBookingPdf } from "./pdf";
import { loadDocumentData } from "./service";
import { saveBusinessDetails, validateBusinessDetails } from "./settings";

const run = TEST_DATABASE_URL ? describe : describe.skip;

run("booking PDFs (real Postgres)", () => {
  let db: Database;
  let pool: Pool;
  let actor: { id: string; label: string };
  beforeEach(async () => {
    if (pool) await pool.end();
    ({ db, pool } = await freshDatabase());
    ({ actor } = await seedSeason(db));
  });
  afterAll(async () => pool?.end());

  it("itemises the price, lists payments and the balance, and copes with any name", async () => {
    const T0 = new Date("2027-01-10T10:00:00Z");
    await saveBusinessDetails(
      db,
      validateBusinessDetails({ name: "Les Quis", address: "Les Quis\nNormandy, France", email: "bookings@lesquis.com", terms: "Deposits are non-refundable. ".repeat(20) }),
      actor,
    );
    await savePaymentSettings(db, { bank: validateBankDetails({ accountName: "Les Quis Ltd", bankName: "Barclays", sortCode: "123456", accountNumber: "12345678" }), cardMode: "deposits" }, actor);
    const { id } = await createBooking(
      db,
      { arrivalDate: "2027-05-15", bookingType: "elf", contact: contact(1), party: { anglers: ["Zoë Brontë", "李雷", null], nonAnglers: ["Pat 🎣"] } },
      actor,
      T0,
    );
    await recordOfflinePayment(db, id, { kind: "deposit", method: "bank_transfer", amountPence: 75_000, paidOn: "2027-01-11" }, actor, T0);

    const data = (await loadDocumentData(db, id, T0))!;
    expect(data.lines.map((l) => [l.label, l.quantity, l.totalPence])).toEqual([
      ["Angler — Elf", 3, 298_500],
      ["Non-angler", 1, 29_500],
    ]);
    expect(data).toMatchObject({ totalPence: 328_000, paidPence: 75_000, outstandingPence: 253_000 });

    for (const kind of ["confirmation", "invoice"] as const) {
      const bytes = await renderBookingPdf(data, kind);
      const pdf = await PDFDocument.load(bytes);
      expect(pdf.getPageCount()).toBeGreaterThanOrEqual(1);
      expect(pdf.getTitle()).toContain(data.booking.reference);
      if (process.env.WRITE_SAMPLE_PDF) writeFileSync(`/tmp/sample-${kind}.pdf`, bytes);
    }
  });
});
