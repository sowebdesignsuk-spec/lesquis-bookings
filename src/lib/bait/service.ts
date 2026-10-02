/**
 * WooCommerce bait shop link.
 *
 * lesquis.com sends each order to /api/woocommerce/webhook (signed with a shared secret).
 * We keep a copy of the order and match it to a booking: by the booking reference the
 * customer typed at checkout, a reference in their order note, or their email address
 * against an upcoming booking. Anything we can't match waits for staff to match by hand.
 */
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { and, asc, desc, eq, gte, inArray, isNull, sql } from "drizzle-orm";
import { type Database, schema } from "@/db";

/* ---------- Settings ---------- */

export interface WooSettings {
  enabled: boolean;
  secret: string;
}
const KEY = "woocommerce";

export async function getWooSettings(db: Database): Promise<WooSettings | null> {
  const [row] = await db.select().from(schema.appSettings).where(eq(schema.appSettings.key, KEY));
  return (row?.value as WooSettings | undefined) ?? null;
}

export async function saveWooSettings(db: Database, value: WooSettings, actor: { id: string; label: string }) {
  await db
    .insert(schema.appSettings)
    .values({ key: KEY, value, updatedByUserId: actor.id })
    .onConflictDoUpdate({ target: schema.appSettings.key, set: { value, updatedByUserId: actor.id } });
  await db.insert(schema.activity).values({ action: "settings.woocommerce_updated", details: { enabled: value.enabled }, actorUserId: actor.id, actorLabel: actor.label });
}

export const newWebhookSecret = () => randomBytes(24).toString("base64url");

/** WooCommerce signs the raw body: base64(HMAC-SHA256(body, secret)). */
export function verifyWooSignature(rawBody: string, signature: string | null, secret: string): boolean {
  if (!signature) return false;
  const expected = createHmac("sha256", secret).update(rawBody, "utf8").digest();
  let given: Buffer;
  try {
    given = Buffer.from(signature, "base64");
  } catch {
    return false;
  }
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/* ---------- Orders ---------- */

export const PREP_STATUSES = ["processing", "completed", "on-hold"] as const;
const REF = /\bLQ\d{2}-[A-Z0-9]{4}\b/i;

export interface WooOrder {
  id: number;
  number?: string;
  status: string;
  date_created_gmt?: string;
  date_created?: string;
  currency?: string;
  total?: string;
  customer_note?: string;
  billing?: { first_name?: string; last_name?: string; email?: string; phone?: string };
  line_items?: Array<{ name?: string; quantity?: number; total?: string; sku?: string }>;
  meta_data?: Array<{ key?: string; value?: unknown }>;
}

const pence = (v: string | undefined) => Math.round(Number(v ?? 0) * 100) || 0;

export function parseWooOrder(o: WooOrder) {
  const meta = new Map((o.meta_data ?? []).map((m) => [m.key ?? "", m.value]));
  const typed = ["lq_booking_reference", "_lq_booking_reference", "_wc_other/lesquis/booking-reference"]
    .map((k) => meta.get(k))
    .find((v) => typeof v === "string" && v.trim()) as string | undefined;
  const name = [o.billing?.first_name, o.billing?.last_name].filter(Boolean).join(" ").trim();
  const created = o.date_created_gmt ? `${o.date_created_gmt}Z` : o.date_created;
  return {
    wooOrderId: o.id,
    wooNumber: o.number ?? String(o.id),
    status: o.status,
    orderedAt: created ? new Date(created) : null,
    customerName: name || null,
    email: o.billing?.email?.trim().toLowerCase() || null,
    phone: o.billing?.phone?.trim() || null,
    totalPence: pence(o.total),
    currency: o.currency ?? "GBP",
    items: (o.line_items ?? []).map((l) => ({ name: l.name ?? "Item", quantity: l.quantity ?? 1, totalPence: pence(l.total), sku: l.sku || null })),
    referenceGiven: typed?.trim().toUpperCase().slice(0, 40) || null,
    customerNote: o.customer_note?.trim().slice(0, 2000) || null,
  };
}

type Parsed = ReturnType<typeof parseWooOrder>;

/** Find the booking an order belongs to. */
export async function matchOrder(db: Database, o: Parsed): Promise<{ bookingId: string; matchedBy: string } | null> {
  const byRef = async (ref: string) => {
    const [b] = await db
      .select({ id: schema.bookings.id })
      .from(schema.bookings)
      .where(sql`upper(${schema.bookings.reference}) = ${ref.toUpperCase()}`);
    return b?.id ?? null;
  };
  const typed = o.referenceGiven?.match(REF)?.[0];
  if (typed) {
    const id = await byRef(typed);
    if (id) return { bookingId: id, matchedBy: "reference" };
  }
  const noted = o.customerNote?.match(REF)?.[0];
  if (noted) {
    const id = await byRef(noted);
    if (id) return { bookingId: id, matchedBy: "note" };
  }
  if (o.email) {
    const since = new Date((o.orderedAt ?? new Date()).getTime() - 7 * 864e5).toISOString().slice(0, 10);
    const [b] = await db
      .select({ id: schema.bookings.id })
      .from(schema.bookings)
      .innerJoin(schema.customers, eq(schema.bookings.customerId, schema.customers.id))
      .where(
        and(
          sql`lower(${schema.customers.email}) = ${o.email}`,
          inArray(schema.bookings.status, ["provisional", "confirmed", "paid_in_full"]),
          gte(schema.bookings.arrivalDate, since),
        ),
      )
      .orderBy(asc(schema.bookings.arrivalDate))
      .limit(1);
    if (b) return { bookingId: b.id, matchedBy: "email" };
  }
  return null;
}

/** Save (or update) an order from the webhook. Staff matches are never overwritten. */
export async function upsertWooOrder(db: Database, order: WooOrder) {
  const o = parseWooOrder(order);
  const [existing] = await db.select().from(schema.baitOrders).where(eq(schema.baitOrders.wooOrderId, o.wooOrderId));
  const keepMatch = existing?.bookingId && existing.matchedBy === "staff";
  const match = keepMatch ? null : await matchOrder(db, o);
  const values = {
    ...o,
    ...(keepMatch ? {} : { bookingId: match?.bookingId ?? existing?.bookingId ?? null, matchedBy: match?.matchedBy ?? existing?.matchedBy ?? null }),
  };
  if (existing) {
    await db.update(schema.baitOrders).set(values).where(eq(schema.baitOrders.id, existing.id));
    return { id: existing.id, created: false, bookingId: values.bookingId ?? existing.bookingId };
  }
  const [row] = await db.insert(schema.baitOrders).values(values).returning({ id: schema.baitOrders.id });
  if (values.bookingId)
    await db.insert(schema.activity).values({
      action: "bait.order_received",
      bookingId: values.bookingId,
      details: { order: o.wooNumber, totalPence: o.totalPence, matchedBy: values.matchedBy },
      actorLabel: "bait shop",
    });
  return { id: row.id, created: true, bookingId: values.bookingId };
}

export async function matchOrderToBooking(db: Database, orderId: string, reference: string | null, by: string) {
  if (!reference) {
    await db.update(schema.baitOrders).set({ bookingId: null, matchedBy: null }).where(eq(schema.baitOrders.id, orderId));
    return null;
  }
  const [b] = await db
    .select({ id: schema.bookings.id })
    .from(schema.bookings)
    .where(sql`upper(${schema.bookings.reference}) = ${reference.trim().toUpperCase()}`);
  if (!b) throw new Error(`No booking with reference ${reference.trim().toUpperCase()}.`);
  await db.update(schema.baitOrders).set({ bookingId: b.id, matchedBy: "staff" }).where(eq(schema.baitOrders.id, orderId));
  await db.insert(schema.activity).values({ action: "bait.order_matched", bookingId: b.id, details: { orderId }, actorLabel: by });
  return b.id;
}

export async function setPrepared(db: Database, orderId: string, prepared: boolean, by: string) {
  await db
    .update(schema.baitOrders)
    .set(prepared ? { preparedAt: new Date(), preparedBy: by } : { preparedAt: null, preparedBy: null })
    .where(eq(schema.baitOrders.id, orderId));
}

/* ---------- Queries ---------- */

export async function unmatchedOrders(db: Database) {
  return db
    .select()
    .from(schema.baitOrders)
    .where(and(isNull(schema.baitOrders.bookingId), inArray(schema.baitOrders.status, [...PREP_STATUSES])))
    .orderBy(desc(schema.baitOrders.orderedAt));
}

export async function recentOrders(db: Database, limit = 50) {
  return db
    .select({ order: schema.baitOrders, reference: schema.bookings.reference, arrivalDate: schema.bookings.arrivalDate })
    .from(schema.baitOrders)
    .leftJoin(schema.bookings, eq(schema.baitOrders.bookingId, schema.bookings.id))
    .orderBy(desc(schema.baitOrders.orderedAt))
    .limit(limit);
}

/** Bait to prepare for an arrival week, grouped by booking. */
export async function prepList(db: Database, arrivalDate: string) {
  const rows = await db
    .select({ order: schema.baitOrders, booking: schema.bookings, customer: schema.customers })
    .from(schema.baitOrders)
    .innerJoin(schema.bookings, eq(schema.baitOrders.bookingId, schema.bookings.id))
    .innerJoin(schema.customers, eq(schema.bookings.customerId, schema.customers.id))
    .where(and(eq(schema.bookings.arrivalDate, arrivalDate), inArray(schema.baitOrders.status, [...PREP_STATUSES])))
    .orderBy(asc(schema.bookings.reference), asc(schema.baitOrders.orderedAt));
  const totals = new Map<string, number>();
  for (const r of rows)
    for (const it of r.order.items as Array<{ name: string; quantity: number }>) totals.set(it.name, (totals.get(it.name) ?? 0) + it.quantity);
  return { rows, totals: [...totals.entries()].sort((a, b) => a[0].localeCompare(b[0])) };
}

export async function ordersForBooking(db: Database, bookingId: string) {
  return db.select().from(schema.baitOrders).where(eq(schema.baitOrders.bookingId, bookingId)).orderBy(desc(schema.baitOrders.orderedAt));
}

export async function countUnmatched(db: Database) {
  const [{ n }] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(schema.baitOrders)
    .where(and(isNull(schema.baitOrders.bookingId), inArray(schema.baitOrders.status, [...PREP_STATUSES])));
  return n;
}
