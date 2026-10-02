import { createHash } from "node:crypto";
import { eq } from "drizzle-orm";
import type { Pool } from "pg";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { type Database, schema } from "@/db";
import { createBooking, recordOfflinePayment } from "@/lib/bookings/service";
import { submitWebsiteEnquiry } from "@/lib/public/service";
import { contact, freshDatabase, party, seedSeason, TEST_DATABASE_URL } from "@/test/db";
import {
  buildUserData,
  cleanAttribution,
  type Fetcher,
  hashEmail,
  isFromMeta,
  type MetaSettings,
  normalisePhone,
  saveMetaSettings,
  sendMetaEvents,
  sourceLabel,
  trackBookingConfirmed,
  trackLead,
  validateMetaSettings,
} from "./meta";

const TOKEN = "EAAB" + "x".repeat(80);
const sha = (v: string) => createHash("sha256").update(v).digest("hex");

/** A fake Meta endpoint that records what it was sent. */
function fakeMeta(status = 200) {
  const calls: Array<{ url: string; body: { data: Array<Record<string, unknown>>; test_event_code?: string } }> = [];
  const fetcher: Fetcher = async (url, init) => {
    calls.push({ url, body: JSON.parse(String(init.body)) });
    return new Response(JSON.stringify(status === 200 ? { events_received: 1, fbtrace_id: "T" } : { error: { message: "Invalid token" } }), {
      status,
    });
  };
  return { calls, fetcher };
}

describe("attribution", () => {
  it("keeps known fields only and builds fbc from the click id", () => {
    const now = new Date(1_800_000_000_000);
    const a = cleanAttribution({ fbclid: " IwAR1 ", utm_campaign: "spring", evil: "<x>", fbp: "nonsense" }, now);
    expect(a).toEqual({ fbclid: "IwAR1", utm_campaign: "spring", fbc: "fb.1.1800000000000.IwAR1" });
    expect(cleanAttribution({ fbc: "fb.1.123.abc", fbclid: "zzz" })?.fbc).toBe("fb.1.123.abc");
    expect(cleanAttribution({})).toBeNull();
    expect(cleanAttribution("x")).toBeNull();
  });

  it("labels where an enquiry came from", () => {
    expect(sourceLabel({ fbclid: "x" })).toBe("Facebook ad");
    expect(sourceLabel({ utm_source: "facebook", utm_campaign: "May" })).toBe("Facebook ad · May");
    expect(sourceLabel({ utm_source: "ig" })).toBe("Instagram");
    expect(sourceLabel({ referrer: "https://www.google.co.uk/" })).toBe("Google");
    expect(sourceLabel({ referrer: "https://www.lesquis.com/book" })).toBeNull();
    expect(isFromMeta({ referrer: "https://l.facebook.com/" })).toBe(true);
    expect(isFromMeta({ utm_source: "newsletter" })).toBe(false);
  });
});

describe("customer data sent to Meta", () => {
  it("is hashed and normalised as Meta specifies", () => {
    expect(hashEmail("  Sam@Example.COM ")).toBe(sha("sam@example.com"));
    expect(normalisePhone("07700 900123")).toBe("447700900123");
    expect(normalisePhone("+44 7700 900123")).toBe("447700900123");
    expect(normalisePhone("0033 6 12 34 56 78")).toBe("33612345678");
    const ud = buildUserData({ email: "a@b.com", phone: "07700900123", firstName: "Sam", lastName: "O'Carp", attribution: { fbc: "fb.1.1.x" } });
    expect(ud).toMatchObject({ em: [sha("a@b.com")], ph: [sha("447700900123")], fn: [sha("sam")], ln: [sha("ocarp")], fbc: "fb.1.1.x" });
    expect(JSON.stringify(ud)).not.toContain("a@b.com");
  });
});

describe("settings", () => {
  it("validates and keeps the saved token when the field is left blank", () => {
    const s = validateMetaSettings({ pixelId: "1234 5678 9012 345", accessToken: TOKEN, enabled: "on" }, null);
    expect(s).toEqual({ enabled: true, pixelId: "123456789012345", accessToken: TOKEN, testEventCode: null });
    expect(validateMetaSettings({ pixelId: "123456789012345", accessToken: "" }, s).accessToken).toBe(TOKEN);
    expect(() => validateMetaSettings({ pixelId: "abc", accessToken: TOKEN }, null)).toThrow(/Pixel/);
    expect(() => validateMetaSettings({ pixelId: "123456789012345", accessToken: "" }, null)).toThrow(/token/);
    expect(() => validateMetaSettings({ pixelId: "123456789012345", accessToken: TOKEN, testEventCode: "hello" }, null)).toThrow(/TEST/);
  });

  it("sends to the Conversions API with the test code when set, and reports errors", async () => {
    const settings: MetaSettings = { enabled: true, pixelId: "123456789012345", accessToken: TOKEN, testEventCode: "TEST123" };
    const ok = fakeMeta();
    const ev = { event_name: "Lead" as const, event_time: 1, event_id: "e1", action_source: "website" as const, user_data: {} };
    expect(await sendMetaEvents(settings, [ev], ok.fetcher)).toMatchObject({ ok: true, received: 1 });
    expect(ok.calls[0].url).toContain("graph.facebook.com/v25.0/123456789012345/events");
    expect(ok.calls[0].body.test_event_code).toBe("TEST123");
    const bad = fakeMeta(400);
    expect(await sendMetaEvents(settings, [ev], bad.fetcher)).toMatchObject({ ok: false, error: "Invalid token" });
  });
});

const run = TEST_DATABASE_URL ? describe : describe.skip;
const NOW = new Date("2027-01-10T10:00:00Z");

run("tracking events (real Postgres)", () => {
  let db: Database;
  let pool: Pool;
  let actor: { id: string; label: string };

  beforeEach(async () => {
    if (pool) await pool.end();
    ({ db, pool } = await freshDatabase());
    ({ actor } = await seedSeason(db));
    await db.update(schema.seasons).set({ publicBookingOpen: true });
  });
  afterAll(async () => pool?.end());

  const enable = (enabled = true) =>
    saveMetaSettings(db, { enabled, pixelId: "123456789012345", accessToken: TOKEN, testEventCode: null }, actor);

  const enquire = () =>
    submitWebsiteEnquiry(
      db,
      {
        arrivalDate: "2027-05-15",
        anglers: 2,
        nonAnglers: 0,
        lake: "draw",
        firstName: "Web",
        lastName: "Visitor",
        email: "web@example.com",
        phone: "07700 900456",
        idempotencyKey: "lead-key-abcdefghijklmnop",
        attribution: { fbclid: "IwAR1", fbc: "fb.1.1700000000000.IwAR1", utm_campaign: "spring" },
      },
      NOW,
    );

  it("does nothing while tracking is off", async () => {
    await enable(false);
    const r = await enquire();
    const meta = fakeMeta();
    expect(await trackLead(db, (r as { enquiryId: string }).enquiryId, {}, meta.fetcher)).toBeNull();
    expect(meta.calls).toHaveLength(0);
  });

  it("sends a Lead with the browser's event id, hashed details and the ad click", async () => {
    await enable();
    const r = await enquire();
    if (!r.ok) throw new Error(r.error);
    const meta = fakeMeta();
    await trackLead(db, r.enquiryId, { ip: "1.2.3.4", userAgent: "UA", estimatePence: r.estimatePence }, meta.fetcher);
    const ev = meta.calls[0].body.data[0];
    expect(ev).toMatchObject({ event_name: "Lead", event_id: "lead-key-abcdefghijklmnop", action_source: "website" });
    expect(ev.user_data).toMatchObject({ em: [hashEmail("web@example.com")], fbc: "fb.1.1700000000000.IwAR1", client_ip_address: "1.2.3.4" });
    expect((ev.custom_data as { value: number }).value).toBeGreaterThan(0);
    const [log] = await db.select().from(schema.activity).where(eq(schema.activity.action, "tracking.meta_sent"));
    expect(log.enquiryId).toBe(r.enquiryId);
  });

  it("sends Purchase once when a website booking is confirmed, never for phone bookings", async () => {
    await enable();
    const r = await enquire();
    if (!r.ok) throw new Error(r.error);
    const { id } = await createBooking(
      db,
      { arrivalDate: "2027-05-15", bookingType: "draw", contact: contact(), party: party(2), enquiryId: r.enquiryId },
      actor,
      NOW,
    );
    const meta = fakeMeta();
    expect(await trackBookingConfirmed(db, id, meta.fetcher)).toBeNull(); // still provisional
    await recordOfflinePayment(db, id, { kind: "deposit", method: "bank_transfer", amountPence: 50_000, paidOn: "2027-01-11" }, actor, NOW);
    await trackBookingConfirmed(db, id, meta.fetcher);
    await trackBookingConfirmed(db, id, meta.fetcher); // second confirmation path: not sent again
    expect(meta.calls).toHaveLength(1);
    expect(meta.calls[0].body.data[0]).toMatchObject({ event_name: "Purchase", event_id: `booking-${id}` });

    const phone = await createBooking(db, { arrivalDate: "2027-05-22", bookingType: "draw", contact: contact(2), party: party(2) }, actor, NOW);
    await recordOfflinePayment(db, phone.id, { kind: "deposit", method: "cash", amountPence: 50_000, paidOn: "2027-01-11" }, actor, NOW);
    expect(await trackBookingConfirmed(db, phone.id, meta.fetcher)).toBeNull();
    expect(meta.calls).toHaveLength(1);
  });
});
