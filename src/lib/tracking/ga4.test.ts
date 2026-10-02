import type { Pool } from "pg";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import type { Database } from "@/db";
import { createBooking, recordOfflinePayment } from "@/lib/bookings/service";
import { submitWebsiteEnquiry } from "@/lib/public/service";
import { contact, freshDatabase, party, seedSeason, TEST_DATABASE_URL } from "@/test/db";
import { clientIdFromCookie, saveGa4Settings, sessionIdFromCookie, trackGa4Lead, trackGa4Purchase, validateGa4Settings } from "./ga4";
import { cleanAttribution, sourceLabel, type Fetcher } from "./meta";

describe("GA4 helpers", () => {
  it("reads GA cookies and validates settings", () => {
    expect(clientIdFromCookie("GA1.1.123456.1700000000")).toBe("123456.1700000000");
    expect(sessionIdFromCookie("GS1.1.1700000123.3.1.1700000200.0.0.0")).toBe("1700000123");
    expect(sessionIdFromCookie("GS2.1.s1700000123$o3$g1$t1700000200")).toBe("1700000123");
    expect(validateGa4Settings({ measurementId: " g-abc123xyz ", apiSecret: "abcdefghijkl", enabled: "on" }, null)).toEqual({
      enabled: true,
      measurementId: "G-ABC123XYZ",
      apiSecret: "abcdefghijkl",
    });
    expect(() => validateGa4Settings({ measurementId: "UA-1234", apiSecret: "abcdefghijkl" }, null)).toThrow(/G-/);
  });

  it("keeps clean GA ids and labels Google Ads clicks", () => {
    expect(cleanAttribution({ ga_client_id: "1.2", ga_session_id: "x", gclid: "abc" })).toEqual({ ga_client_id: "1.2", gclid: "abc" });
    expect(sourceLabel({ gclid: "abc", utm_campaign: "Brand" })).toBe("Google Ads · Brand");
  });
});

const run = TEST_DATABASE_URL ? describe : describe.skip;

run("GA4 events (real Postgres)", () => {
  let db: Database;
  let pool: Pool;
  let actor: { id: string; label: string };
  beforeEach(async () => {
    if (pool) await pool.end();
    ({ db, pool } = await freshDatabase());
    ({ actor } = await seedSeason(db));
  });
  afterAll(async () => pool?.end());

  it("sends generate_lead with the visitor's GA ids, then purchase once", async () => {
    const { schema } = await import("@/db");
    await db.update(schema.seasons).set({ publicBookingOpen: true });
    await saveGa4Settings(db, { enabled: true, measurementId: "G-TEST123", apiSecret: "secretsecret" }, actor);
    const calls: Array<{ url: string; body: { client_id: string; events: Array<{ name: string; params: Record<string, unknown> }> } }> = [];
    const fetcher: Fetcher = async (url, init) => {
      calls.push({ url, body: JSON.parse(String(init.body)) });
      return new Response(null, { status: 204 });
    };
    const NOW = new Date("2027-01-10T10:00:00Z");
    const r = await submitWebsiteEnquiry(
      db,
      {
        arrivalDate: "2027-05-15", anglers: 2, nonAnglers: 0, lake: "draw", firstName: "Web", lastName: "V", email: "web@example.com", phone: "0770",
        idempotencyKey: "ga4-key-abcdefghijklmnop", attribution: { ga_client_id: "111.222", ga_session_id: "1700000123" },
      },
      NOW,
    );
    if (!r.ok) throw new Error(r.error);
    await trackGa4Lead(db, r.enquiryId, { estimatePence: r.estimatePence }, fetcher);
    expect(calls[0].url).toContain("measurement_id=G-TEST123");
    expect(calls[0].body).toMatchObject({ client_id: "111.222", events: [{ name: "generate_lead", params: { session_id: "1700000123", currency: "GBP" } }] });

    const { id } = await createBooking(db, { arrivalDate: "2027-05-15", bookingType: "draw", contact: contact(1), party: party(2), enquiryId: r.enquiryId }, actor, NOW);
    await recordOfflinePayment(db, id, { kind: "deposit", method: "cash", amountPence: 50_000, paidOn: "2027-01-10" }, actor, NOW);
    await trackGa4Purchase(db, id, fetcher);
    await trackGa4Purchase(db, id, fetcher);
    expect(calls).toHaveLength(2);
    expect(calls[1].body.events[0]).toMatchObject({ name: "purchase", params: { value: 1890, currency: "GBP" } });
  });
});
