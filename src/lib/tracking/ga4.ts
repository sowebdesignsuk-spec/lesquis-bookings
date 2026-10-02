/**
 * Google Analytics 4 via the Measurement Protocol (server-side): "generate_lead" for each
 * website enquiry and "purchase" when that booking is confirmed. The visitor's GA client
 * and session ids are captured by /embed.js from lesquis.com's _ga cookies, so the events
 * join the visitor's session (and its campaign) in GA.
 */
import { and, eq, sql } from "drizzle-orm";
import { type Database, schema } from "@/db";
import type { Attribution, Fetcher } from "./meta";

export interface Ga4Settings {
  enabled: boolean;
  measurementId: string;
  apiSecret: string;
}
const KEY = "ga4_tracking";

export async function getGa4Settings(db: Database): Promise<Ga4Settings | null> {
  const [row] = await db.select().from(schema.appSettings).where(eq(schema.appSettings.key, KEY));
  return (row?.value as Ga4Settings | undefined) ?? null;
}

export function validateGa4Settings(input: Record<string, string | undefined>, existing: Ga4Settings | null): Ga4Settings {
  const measurementId = (input.measurementId ?? "").trim().toUpperCase();
  if (!/^G-[A-Z0-9]{4,15}$/.test(measurementId)) throw new Error("The Measurement ID looks like G-XXXXXXXXXX.");
  const apiSecret = (input.apiSecret ?? "").trim() || existing?.apiSecret || "";
  if (!apiSecret) throw new Error("Paste the Measurement Protocol API secret.");
  if (apiSecret.length < 10) throw new Error("That API secret looks too short.");
  return { enabled: input.enabled === "on", measurementId, apiSecret };
}

export async function saveGa4Settings(db: Database, value: Ga4Settings, actor: { id: string; label: string }) {
  await db
    .insert(schema.appSettings)
    .values({ key: KEY, value, updatedByUserId: actor.id })
    .onConflictDoUpdate({ target: schema.appSettings.key, set: { value, updatedByUserId: actor.id } });
  await db.insert(schema.activity).values({
    action: "settings.ga4_updated",
    details: { enabled: value.enabled, measurementId: value.measurementId },
    actorUserId: actor.id,
    actorLabel: actor.label,
  });
}

/** "GA1.1.123.456" → "123.456" */
export function clientIdFromCookie(ga: string | undefined | null): string | null {
  const m = ga?.match(/^GA\d\.\d+\.(\d+\.\d+)$/);
  return m ? m[1] : null;
}

/** _ga_<container>: "GS1.1.1700000000.3.1…" or "GS2.1.s1700000000$o3$g1…" → "1700000000" */
export function sessionIdFromCookie(gs: string | undefined | null): string | null {
  const m = gs?.match(/^GS1\.\d+\.(\d+)\./) ?? gs?.match(/^GS2\.\d+\.s(\d+)/);
  return m ? m[1] : null;
}

export interface Ga4Event {
  name: "generate_lead" | "purchase" | "test_event";
  params: Record<string, unknown>;
}

export async function sendGa4(
  s: Ga4Settings,
  clientId: string,
  events: Ga4Event[],
  opts: { debug?: boolean; fetcher?: Fetcher } = {},
): Promise<{ ok: boolean; error?: string }> {
  const host = opts.debug ? "https://www.google-analytics.com/debug/mp/collect" : "https://www.google-analytics.com/mp/collect";
  const url = `${host}?measurement_id=${encodeURIComponent(s.measurementId)}&api_secret=${encodeURIComponent(s.apiSecret)}`;
  try {
    const res = await (opts.fetcher ?? fetch)(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ client_id: clientId, events }),
      signal: AbortSignal.timeout(8000),
    });
    if (opts.debug) {
      const data = (await res.json().catch(() => ({}))) as { validationMessages?: Array<{ description?: string }> };
      const msg = data.validationMessages?.[0]?.description;
      return msg ? { ok: false, error: msg } : { ok: res.ok };
    }
    // The live endpoint always answers 2xx without detail.
    return res.ok ? { ok: true } : { ok: false, error: `Google returned ${res.status}` };
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}

const randomClientId = () => `${Math.floor(Math.random() * 2_147_483_647)}.${Math.floor(Date.now() / 1000)}`;

function idsFrom(a: Attribution | null) {
  return { clientId: a?.ga_client_id ?? null, sessionId: a?.ga_session_id ?? null };
}

async function log(db: Database, refs: { enquiryId?: string; bookingId?: string }, event: string, r: { ok: boolean; error?: string }) {
  await db.insert(schema.activity).values({
    action: r.ok ? "tracking.ga4_sent" : "tracking.ga4_failed",
    enquiryId: refs.enquiryId,
    bookingId: refs.bookingId,
    details: { event, ...(r.ok ? {} : { error: r.error }) },
    actorLabel: "system",
  });
}

/** GA4 "generate_lead" for a website enquiry. Never throws. */
export async function trackGa4Lead(db: Database, enquiryId: string, ctx: { estimatePence?: number | null }, fetcher?: Fetcher) {
  try {
    const s = await getGa4Settings(db);
    if (!s?.enabled) return null;
    const [e] = await db.select().from(schema.enquiries).where(eq(schema.enquiries.id, enquiryId));
    if (!e) return null;
    const { clientId, sessionId } = idsFrom((e.attribution as Attribution | null) ?? null);
    const r = await sendGa4(
      s,
      clientId ?? randomClientId(),
      [
        {
          name: "generate_lead",
          params: {
            currency: "GBP",
            ...(ctx.estimatePence ? { value: ctx.estimatePence / 100 } : {}),
            lead_source: "booking_widget",
            ...(sessionId ? { session_id: sessionId } : {}),
            engagement_time_msec: 1,
          },
        },
      ],
      { fetcher },
    );
    await log(db, { enquiryId }, "generate_lead", r);
    return r;
  } catch (err) {
    console.error("[ga4] lead failed", err);
    return null;
  }
}

/** GA4 "purchase" once when a booking from a website enquiry is confirmed. Never throws. */
export async function trackGa4Purchase(db: Database, bookingId: string, fetcher?: Fetcher) {
  try {
    const s = await getGa4Settings(db);
    if (!s?.enabled) return null;
    const [row] = await db
      .select({ booking: schema.bookings, enquiry: schema.enquiries })
      .from(schema.bookings)
      .leftJoin(schema.enquiries, eq(schema.bookings.enquiryId, schema.enquiries.id))
      .where(eq(schema.bookings.id, bookingId));
    if (!row || !["confirmed", "paid_in_full", "completed"].includes(row.booking.status) || row.enquiry?.source !== "website") return null;
    const [already] = await db
      .select({ id: schema.activity.id })
      .from(schema.activity)
      .where(and(eq(schema.activity.bookingId, bookingId), eq(schema.activity.action, "tracking.ga4_sent"), sql`${schema.activity.details}->>'event' = 'purchase'`));
    if (already) return null;
    const { clientId, sessionId } = idsFrom((row.enquiry.attribution as Attribution | null) ?? null);
    const b = row.booking;
    const r = await sendGa4(
      s,
      clientId ?? randomClientId(),
      [
        {
          name: "purchase",
          params: {
            currency: "GBP",
            value: b.quotedTotalPence / 100,
            transaction_id: b.reference,
            items: [{ item_id: b.bookingType, item_name: `Les Quis holiday ${b.arrivalDate}`, price: b.quotedTotalPence / 100, quantity: 1 }],
            ...(sessionId ? { session_id: sessionId } : {}),
            engagement_time_msec: 1,
          },
        },
      ],
      { fetcher },
    );
    await log(db, { bookingId }, "purchase", r);
    return r;
  } catch (err) {
    console.error("[ga4] purchase failed", err);
    return null;
  }
}
