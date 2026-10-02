/**
 * Facebook (Meta) ad tracking.
 *
 * - Attribution: where a website enquiry came from (fbclid, UTM tags, Meta browser ids),
 *   captured by /embed.js on lesquis.com and stored on the enquiry.
 * - Conversions API: server-to-Meta events — "Lead" when an enquiry arrives and
 *   "Purchase" when that customer's booking is confirmed. Personal details are SHA-256
 *   hashed before sending, as Meta requires. The browser Pixel (if lesquis.com has one)
 *   fires "Lead" with the same event ID, so Meta counts each lead once.
 */
import { createHash } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { type Database, schema } from "@/db";

export const META_API_VERSION = "v25.0";

/* ---------- Settings ---------- */

export interface MetaSettings {
  enabled: boolean;
  pixelId: string;
  accessToken: string;
  /** From Events Manager → Test events. Only while testing; leave blank in normal use. */
  testEventCode: string | null;
}

const KEY = "meta_tracking";

export async function getMetaSettings(db: Database): Promise<MetaSettings | null> {
  const [row] = await db.select().from(schema.appSettings).where(eq(schema.appSettings.key, KEY));
  return (row?.value as MetaSettings | undefined) ?? null;
}

export function validateMetaSettings(input: Record<string, string | undefined>, existing: MetaSettings | null): MetaSettings {
  const pixelId = (input.pixelId ?? "").replace(/\s/g, "");
  if (!/^\d{10,20}$/.test(pixelId)) throw new Error("The Pixel (dataset) ID should be a long number, e.g. 123456789012345.");
  // A blank token field keeps the saved token (it is never shown again once saved).
  const tokenInput = (input.accessToken ?? "").trim();
  const accessToken = tokenInput || existing?.accessToken || "";
  if (!accessToken) throw new Error("Paste the Conversions API access token from Events Manager.");
  if (accessToken.length < 50) throw new Error("That access token looks too short — copy the whole token.");
  const testEventCode = (input.testEventCode ?? "").trim() || null;
  if (testEventCode && !/^TEST\w+$/i.test(testEventCode)) throw new Error("Test event codes look like TEST12345.");
  return { enabled: input.enabled === "on", pixelId, accessToken, testEventCode };
}

export async function saveMetaSettings(db: Database, value: MetaSettings, actor: { id: string; label: string }) {
  await db
    .insert(schema.appSettings)
    .values({ key: KEY, value, updatedByUserId: actor.id })
    .onConflictDoUpdate({ target: schema.appSettings.key, set: { value, updatedByUserId: actor.id } });
  await db.insert(schema.activity).values({
    action: "settings.meta_tracking_updated",
    details: { enabled: value.enabled, pixelId: value.pixelId, testing: !!value.testEventCode },
    actorUserId: actor.id,
    actorLabel: actor.label,
  });
}

/* ---------- Attribution ---------- */

export interface Attribution {
  fbclid?: string;
  /** Google Ads click id. */
  gclid?: string;
  fbc?: string;
  fbp?: string;
  utm_source?: string;
  utm_medium?: string;
  utm_campaign?: string;
  utm_content?: string;
  utm_term?: string;
  /** Google Analytics ids from lesquis.com's _ga cookies. */
  ga_client_id?: string;
  ga_session_id?: string;
  /** Page on lesquis.com where the enquiry was made. */
  page?: string;
  referrer?: string;
}

const ATTR_KEYS: Array<keyof Attribution> = [
  "fbclid",
  "gclid",
  "fbc",
  "fbp",
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "utm_content",
  "utm_term",
  "ga_client_id",
  "ga_session_id",
  "page",
  "referrer",
];

/** Keep only known keys, trimmed and length-limited — this comes from the browser. */
export function cleanAttribution(raw: unknown, now: Date = new Date()): Attribution | null {
  if (!raw || typeof raw !== "object") return null;
  const out: Attribution = {};
  for (const k of ATTR_KEYS) {
    const v = (raw as Record<string, unknown>)[k];
    if (typeof v === "string" && v.trim()) out[k] = v.trim().slice(0, k === "page" || k === "referrer" ? 500 : 300);
  }
  if (out.fbp && !/^fb\.\d\.\d+\.\d+$/.test(out.fbp)) delete out.fbp;
  if (out.fbc && !/^fb\.\d\.\d+\./.test(out.fbc)) delete out.fbc;
  if (out.ga_client_id && !/^\d+\.\d+$/.test(out.ga_client_id)) delete out.ga_client_id;
  if (out.ga_session_id && !/^\d+$/.test(out.ga_session_id)) delete out.ga_session_id;
  // No _fbc cookie but we have the click id: build fbc as Meta specifies.
  if (!out.fbc && out.fbclid) out.fbc = `fb.1.${now.getTime()}.${out.fbclid}`;
  return Object.keys(out).length ? out : null;
}

/** "Facebook ad", "Instagram", "Google", … for staff screens. */
export function sourceLabel(a: Attribution | null | undefined): string | null {
  if (!a) return null;
  const src = (a.utm_source ?? "").toLowerCase();
  if (a.fbclid || /facebook|^fb$|meta/.test(src)) return a.utm_campaign ? `Facebook ad · ${a.utm_campaign}` : "Facebook ad";
  if (a.gclid || (/google/.test(src) && /cpc|ppc|paid/.test((a.utm_medium ?? "").toLowerCase())))
    return a.utm_campaign ? `Google Ads · ${a.utm_campaign}` : "Google Ads";
  if (/instagram|^ig$/.test(src)) return a.utm_campaign ? `Instagram · ${a.utm_campaign}` : "Instagram";
  if (src) return a.utm_campaign ? `${a.utm_source} · ${a.utm_campaign}` : a.utm_source!;
  if (a.referrer) {
    try {
      const host = new URL(a.referrer).hostname.replace(/^www\./, "");
      if (/facebook|fb\.com/.test(host)) return "Facebook";
      if (/instagram/.test(host)) return "Instagram";
      if (/google\./.test(host)) return "Google";
      if (!/lesquis\.com$/.test(host)) return host;
    } catch {
      /* ignore */
    }
  }
  return null;
}

export function isFromMeta(a: Attribution | null | undefined): boolean {
  const label = sourceLabel(a);
  return !!label && /^(Facebook|Instagram)/.test(label);
}

/* ---------- Hashing (Meta customer information parameters) ---------- */

const sha256 = (v: string) => createHash("sha256").update(v).digest("hex");

export function hashEmail(email: string): string {
  return sha256(email.trim().toLowerCase());
}

/** Digits only with country code; UK numbers starting 0 become 44… */
export function normalisePhone(phone: string): string | null {
  let d = phone.replace(/\D/g, "");
  if (!d) return null;
  if (d.startsWith("00")) d = d.slice(2);
  else if (d.startsWith("0")) d = `44${d.slice(1)}`;
  return d.length >= 10 ? d : null;
}

export function hashName(name: string): string | null {
  const n = name.trim().toLowerCase().replace(/[^\p{L}]/gu, "");
  return n ? sha256(n) : null;
}

/* ---------- Events ---------- */

export interface ServerEvent {
  event_name: "Lead" | "Purchase";
  event_time: number;
  event_id: string;
  action_source: "website" | "system_generated";
  event_source_url?: string;
  user_data: Record<string, string | string[]>;
  custom_data?: Record<string, string | number>;
}

export function buildUserData(p: {
  email: string;
  phone?: string | null;
  firstName?: string | null;
  lastName?: string | null;
  attribution?: Attribution | null;
  ip?: string | null;
  userAgent?: string | null;
}) {
  const ud: Record<string, string | string[]> = { em: [hashEmail(p.email)], country: [sha256("gb")] };
  const ph = p.phone ? normalisePhone(p.phone) : null;
  if (ph) ud.ph = [sha256(ph)];
  const fn = p.firstName ? hashName(p.firstName) : null;
  const ln = p.lastName ? hashName(p.lastName) : null;
  if (fn) ud.fn = [fn];
  if (ln) ud.ln = [ln];
  if (p.attribution?.fbc) ud.fbc = p.attribution.fbc;
  if (p.attribution?.fbp) ud.fbp = p.attribution.fbp;
  if (p.ip) ud.client_ip_address = p.ip;
  if (p.userAgent) ud.client_user_agent = p.userAgent;
  return ud;
}

export type Fetcher = (url: string, init: RequestInit) => Promise<Response>;

export interface SendResult {
  ok: boolean;
  received?: number;
  error?: string;
  fbtraceId?: string;
}

export async function sendMetaEvents(settings: MetaSettings, events: ServerEvent[], fetcher: Fetcher = fetch): Promise<SendResult> {
  const url = `https://graph.facebook.com/${META_API_VERSION}/${settings.pixelId}/events?access_token=${encodeURIComponent(settings.accessToken)}`;
  const body: Record<string, unknown> = { data: events };
  if (settings.testEventCode) body.test_event_code = settings.testEventCode;
  try {
    const res = await fetcher(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(8000),
    });
    const data = (await res.json().catch(() => ({}))) as {
      events_received?: number;
      fbtrace_id?: string;
      error?: { message?: string; fbtrace_id?: string };
    };
    if (!res.ok) return { ok: false, error: data.error?.message ?? `Meta returned ${res.status}`, fbtraceId: data.error?.fbtrace_id };
    return { ok: true, received: data.events_received, fbtraceId: data.fbtrace_id };
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}

async function logTracking(
  db: Database,
  refs: { enquiryId?: string; bookingId?: string },
  eventName: string,
  eventId: string,
  r: SendResult,
) {
  await db.insert(schema.activity).values({
    action: r.ok ? "tracking.meta_sent" : "tracking.meta_failed",
    enquiryId: refs.enquiryId,
    bookingId: refs.bookingId,
    details: { event: eventName, eventId, ...(r.ok ? { received: r.received } : { error: r.error }), fbtraceId: r.fbtraceId },
    actorLabel: "system",
  });
}

/** Send "Lead" for a website enquiry. Never throws — tracking must not break enquiries. */
export async function trackLead(
  db: Database,
  enquiryId: string,
  ctx: { ip?: string | null; userAgent?: string | null; estimatePence?: number | null },
  fetcher: Fetcher = fetch,
) {
  try {
    const settings = await getMetaSettings(db);
    if (!settings?.enabled) return null;
    const [e] = await db.select().from(schema.enquiries).where(eq(schema.enquiries.id, enquiryId));
    if (!e) return null;
    const attribution = (e.attribution as Attribution | null) ?? null;
    const eventId = e.idempotencyKey ?? e.id;
    const event: ServerEvent = {
      event_name: "Lead",
      event_time: Math.floor(e.createdAt.getTime() / 1000),
      event_id: eventId,
      action_source: "website",
      event_source_url: attribution?.page,
      user_data: buildUserData({ ...e, attribution, ip: ctx.ip, userAgent: ctx.userAgent }),
      custom_data: {
        currency: "GBP",
        ...(ctx.estimatePence ? { value: ctx.estimatePence / 100 } : {}),
        content_name: e.arrivalDate ? `Week of ${e.arrivalDate}` : "Booking enquiry",
        content_category: e.lakePreference,
      },
    };
    const r = await sendMetaEvents(settings, [event], fetcher);
    await logTracking(db, { enquiryId }, "Lead", eventId, r);
    return r;
  } catch (err) {
    console.error("[meta] lead tracking failed", err);
    return null;
  }
}

/**
 * Send "Purchase" when a booking that came from a website enquiry is confirmed (deposit
 * paid). Sent once per booking; the value is the holiday total.
 */
export async function trackBookingConfirmed(db: Database, bookingId: string, fetcher: Fetcher = fetch) {
  try {
    const settings = await getMetaSettings(db);
    if (!settings?.enabled) return null;
    const [row] = await db
      .select({ booking: schema.bookings, customer: schema.customers, enquiry: schema.enquiries })
      .from(schema.bookings)
      .innerJoin(schema.customers, eq(schema.bookings.customerId, schema.customers.id))
      .leftJoin(schema.enquiries, eq(schema.bookings.enquiryId, schema.enquiries.id))
      .where(eq(schema.bookings.id, bookingId));
    if (!row || !["confirmed", "paid_in_full", "completed"].includes(row.booking.status)) return null;
    // Only bookings that started on the website are attributable to ads.
    if (row.enquiry?.source !== "website") return null;
    const [already] = await db
      .select({ id: schema.activity.id })
      .from(schema.activity)
      .where(
        and(
          eq(schema.activity.bookingId, bookingId),
          eq(schema.activity.action, "tracking.meta_sent"),
          sql`${schema.activity.details}->>'event' = 'Purchase'`,
        ),
      );
    if (already) return null;

    const attribution = (row.enquiry?.attribution as Attribution | null) ?? null;
    const eventId = `booking-${bookingId}`;
    const event: ServerEvent = {
      event_name: "Purchase",
      event_time: Math.floor(Date.now() / 1000),
      event_id: eventId,
      action_source: "system_generated",
      event_source_url: attribution?.page,
      user_data: buildUserData({ ...row.customer, attribution }),
      custom_data: {
        currency: "GBP",
        value: row.booking.quotedTotalPence / 100,
        content_name: `Les Quis holiday ${row.booking.arrivalDate}`,
        order_id: row.booking.reference,
      },
    };
    const r = await sendMetaEvents(settings, [event], fetcher);
    await logTracking(db, { bookingId }, "Purchase", eventId, r);
    return r;
  } catch (err) {
    console.error("[meta] purchase tracking failed", err);
    return null;
  }
}

