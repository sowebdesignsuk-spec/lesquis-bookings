import { createHmac } from "node:crypto";
import { eq } from "drizzle-orm";
import type { Pool } from "pg";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { type Database, schema } from "@/db";
import { createBooking } from "@/lib/bookings/service";
import { contact, freshDatabase, party, seedSeason, TEST_DATABASE_URL } from "@/test/db";
import { matchOrderToBooking, parseWooOrder, prepList, saveWooSettings, unmatchedOrders, upsertWooOrder, verifyWooSignature, type WooOrder } from "./service";

const order = (over: Partial<WooOrder> = {}): WooOrder => ({
  id: 501,
  number: "501",
  status: "processing",
  date_created_gmt: "2027-04-01T10:00:00",
  currency: "GBP",
  total: "84.50",
  billing: { first_name: "Lead", last_name: "Angler1", email: "Lead1@Example.com", phone: "0770" },
  line_items: [
    { name: "Boilies 10kg", quantity: 2, total: "70.00" },
    { name: "Pellets 5kg", quantity: 1, total: "14.50" },
  ],
  meta_data: [],
  ...over,
});

describe("WooCommerce webhooks", () => {
  it("accepts only correctly signed bodies", () => {
    const body = JSON.stringify(order());
    const sig = createHmac("sha256", "s3cret").update(body).digest("base64");
    expect(verifyWooSignature(body, sig, "s3cret")).toBe(true);
    expect(verifyWooSignature(body, sig, "other")).toBe(false);
    expect(verifyWooSignature(body + " ", sig, "s3cret")).toBe(false);
    expect(verifyWooSignature(body, null, "s3cret")).toBe(false);
  });

  it("reads the order, items and the typed booking reference", () => {
    const o = parseWooOrder(order({ meta_data: [{ key: "lq_booking_reference", value: " lq27-ab12 " }] }));
    expect(o).toMatchObject({ wooOrderId: 501, totalPence: 8450, email: "lead1@example.com", referenceGiven: "LQ27-AB12", customerName: "Lead Angler1" });
    expect(o.items).toEqual([
      { name: "Boilies 10kg", quantity: 2, totalPence: 7000, sku: null },
      { name: "Pellets 5kg", quantity: 1, totalPence: 1450, sku: null },
    ]);
    expect(o.orderedAt?.toISOString()).toBe("2027-04-01T10:00:00.000Z");
  });
});

const run = TEST_DATABASE_URL ? describe : describe.skip;

run("bait orders (real Postgres)", () => {
  let db: Database;
  let pool: Pool;
  let actor: { id: string; label: string };
  beforeEach(async () => {
    if (pool) await pool.end();
    ({ db, pool } = await freshDatabase());
    ({ actor } = await seedSeason(db));
  });
  afterAll(async () => pool?.end());

  const T0 = new Date("2027-01-10T10:00:00Z");

  it("matches by typed reference, note or email; the rest wait for staff; updates keep staff matches", async () => {
    const a = await createBooking(db, { arrivalDate: "2027-05-15", bookingType: "draw", contact: contact(1), party: party(2) }, actor, T0);
    const b = await createBooking(db, { arrivalDate: "2027-05-22", bookingType: "draw", contact: contact(2), party: party(2) }, actor, T0);
    // Holds would have lapsed by April; confirm both so they count as upcoming bookings.
    await db.update(schema.bookings).set({ status: "confirmed" });
    const [ra] = await db.select().from(schema.bookings).where(eq(schema.bookings.id, a.id));
    const [rb] = await db.select().from(schema.bookings).where(eq(schema.bookings.id, b.id));

    expect((await upsertWooOrder(db, order({ id: 1, meta_data: [{ key: "lq_booking_reference", value: rb.reference }] }))).bookingId).toBe(b.id);
    expect((await upsertWooOrder(db, order({ id: 2, billing: { email: "x@y.com" }, customer_note: `for ${ra.reference.toLowerCase()} please` }))).bookingId).toBe(a.id);
    expect((await upsertWooOrder(db, order({ id: 3 }))).bookingId).toBe(a.id); // email lead1@example.com → next booking
    expect((await upsertWooOrder(db, order({ id: 4, billing: { email: "stranger@example.com" } }))).bookingId).toBeNull();

    const waiting = await unmatchedOrders(db);
    expect(waiting.map((o) => o.wooOrderId)).toEqual([4]);
    await expect(matchOrderToBooking(db, waiting[0].id, "LQ99-ZZZZ", "staff")).rejects.toThrow(/No booking/);
    await matchOrderToBooking(db, waiting[0].id, rb.reference.toLowerCase(), "staff");
    // A later "order updated" webhook doesn't undo the staff match.
    await upsertWooOrder(db, order({ id: 4, status: "completed", billing: { email: "stranger@example.com" } }));
    const [o4] = await db.select().from(schema.baitOrders).where(eq(schema.baitOrders.wooOrderId, 4));
    expect(o4).toMatchObject({ bookingId: b.id, matchedBy: "staff", status: "completed" });

    const prep = await prepList(db, "2027-05-15");
    expect(prep.rows).toHaveLength(2);
    expect(prep.totals).toEqual([
      ["Boilies 10kg", 4],
      ["Pellets 5kg", 2],
    ]);
    await upsertWooOrder(db, order({ id: 2, status: "cancelled", billing: { email: "x@y.com" }, customer_note: ra.reference }));
    expect((await prepList(db, "2027-05-15")).rows).toHaveLength(1); // cancelled orders drop off the prep list
  });

  it("the webhook route checks the signature and stores the order", async () => {
    vi.resetModules();
    vi.doMock("@/db", async (orig) => ({ ...(await orig<typeof import("@/db")>()), db: () => db }));
    const { POST } = await import("@/app/api/woocommerce/webhook/route");
    const send = (body: string, sig: string | null) =>
      POST(new Request("http://x/api/woocommerce/webhook", { method: "POST", body, headers: { "x-wc-webhook-topic": "order.created", ...(sig ? { "x-wc-webhook-signature": sig } : {}) } }));

    expect((await send(JSON.stringify(order()), "x")).status).toBe(503); // not set up
    await saveWooSettings(db, { enabled: true, secret: "s3cret" }, actor);
    expect((await send("webhook_id=12", null)).status).toBe(200); // WooCommerce ping
    const body = JSON.stringify(order({ id: 77 }));
    expect((await send(body, "bad")).status).toBe(401);
    const ok = await send(body, createHmac("sha256", "s3cret").update(body).digest("base64"));
    expect(ok.status).toBe(200);
    expect(await db.select().from(schema.baitOrders).where(eq(schema.baitOrders.wooOrderId, 77))).toHaveLength(1);
    vi.doUnmock("@/db");
  });
});
