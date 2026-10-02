/**
 * Booking service — every change to bookings goes through here.
 *
 * Each write runs in a transaction that first locks the affected trip_week row(s)
 * (SELECT … FOR UPDATE). Two staff members acting on the same week are therefore
 * processed one after the other, and the capacity check always sees the latest data.
 */
import { and, asc, eq, gte, inArray, lte, sql } from "drizzle-orm";
import { type Database, schema } from "@/db";
import { type Allocation, type BookingType, type CapacitySettings, checkFit, type Violation } from "@/lib/capacity/engine";
import { type BookingStatus, effectiveStatus, holdExpiry, usesCapacity } from "@/lib/capacity/status";
import { calculateQuote } from "@/lib/pricing/quote";
import { balanceDueDate, isInsideBalanceWindow } from "@/lib/pricing/season";

export type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];
type Exec = Database | Tx;

export class BookingError extends Error {
  constructor(
    message: string,
    public violations: Violation[] = [],
  ) {
    super(message);
    this.name = "BookingError";
  }
}

export interface Actor {
  id: string | null;
  label: string;
}

/* ---------- Helpers ---------- */

const REF_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no 0/O, 1/I
export function makeReference(arrivalDate: string, rand: () => number = Math.random): string {
  let code = "";
  for (let i = 0; i < 4; i++) code += REF_ALPHABET[Math.floor(rand() * REF_ALPHABET.length)];
  return `LQ${arrivalDate.slice(2, 4)}-${code}`;
}

export function todayIso(now: Date = new Date()): string {
  // Business dates are UK dates.
  return now.toLocaleDateString("en-CA", { timeZone: "Europe/London" });
}

export function capacityFromSeason(s: typeof schema.seasons.$inferSelect): CapacitySettings {
  return {
    drawPool: s.drawPool,
    oldLongSwims: s.oldLongSwims,
    elfSwims: s.elfSwims,
    elfExclusiveMin: s.elfExclusiveMin,
    bay: s.bay,
    bayExclusiveMin: s.bayExclusiveMin,
    bayExclusiveMax: s.bayExclusiveMax,
  };
}

/** Lock week rows in a fixed order (avoids deadlocks when moving between weeks). */
async function lockWeeks(tx: Tx, dates: string[]) {
  const unique = [...new Set(dates)].sort();
  const rows = await tx
    .select()
    .from(schema.tripWeeks)
    .where(inArray(schema.tripWeeks.arrivalDate, unique))
    .orderBy(asc(schema.tripWeeks.arrivalDate))
    .for("update");
  if (rows.length !== unique.length) throw new BookingError("That Saturday isn't set up as a trip week.");
  return new Map(rows.map((r) => [r.arrivalDate, r]));
}

async function seasonFor(exec: Exec, year: number) {
  const [season] = await exec.select().from(schema.seasons).where(eq(schema.seasons.year, year));
  if (!season) throw new BookingError(`The ${year} season hasn't been set up.`);
  return season;
}

/** Active allocations (bookings currently using places) for a week. */
export async function weekAllocations(exec: Exec, arrivalDate: string, now: Date = new Date()): Promise<Allocation[]> {
  const rows = await exec
    .select({
      id: schema.bookings.id,
      type: schema.bookings.bookingType,
      status: schema.bookings.status,
      holdExpiresAt: schema.bookings.holdExpiresAt,
      anglers: sql<number>`count(${schema.passengers.id})::int`,
    })
    .from(schema.bookings)
    .leftJoin(
      schema.passengers,
      and(eq(schema.passengers.bookingId, schema.bookings.id), eq(schema.passengers.role, "angler")),
    )
    .where(
      and(
        eq(schema.bookings.arrivalDate, arrivalDate),
        inArray(schema.bookings.status, ["provisional", "confirmed", "paid_in_full", "completed"]),
      ),
    )
    .groupBy(schema.bookings.id);
  return rows
    .filter((r) => usesCapacity({ status: r.status, holdExpiresAt: r.holdExpiresAt }, now))
    .map((r) => ({ id: r.id, type: r.type, anglers: r.anglers }));
}

/** Active allocations for every week in a date range, in one query (used by the website widget). */
export async function allocationsByWeek(
  exec: Exec,
  fromDate: string,
  toDate: string,
  now: Date = new Date(),
): Promise<Map<string, Allocation[]>> {
  const rows = await exec
    .select({
      id: schema.bookings.id,
      arrivalDate: schema.bookings.arrivalDate,
      type: schema.bookings.bookingType,
      status: schema.bookings.status,
      holdExpiresAt: schema.bookings.holdExpiresAt,
      anglers: sql<number>`count(${schema.passengers.id})::int`,
    })
    .from(schema.bookings)
    .leftJoin(
      schema.passengers,
      and(eq(schema.passengers.bookingId, schema.bookings.id), eq(schema.passengers.role, "angler")),
    )
    .where(
      and(
        gte(schema.bookings.arrivalDate, fromDate),
        lte(schema.bookings.arrivalDate, toDate),
        inArray(schema.bookings.status, ["provisional", "confirmed", "paid_in_full", "completed"]),
      ),
    )
    .groupBy(schema.bookings.id);
  const map = new Map<string, Allocation[]>();
  for (const r of rows) {
    if (!usesCapacity({ status: r.status, holdExpiresAt: r.holdExpiresAt }, now)) continue;
    const list = map.get(r.arrivalDate) ?? [];
    list.push({ id: r.id, type: r.type, anglers: r.anglers });
    map.set(r.arrivalDate, list);
  }
  return map;
}

async function logActivity(
  exec: Exec,
  actor: Actor,
  action: string,
  refs: { bookingId?: string; enquiryId?: string },
  details?: Record<string, unknown>,
  note?: string,
) {
  await exec.insert(schema.activity).values({
    action,
    bookingId: refs.bookingId,
    enquiryId: refs.enquiryId,
    details,
    note,
    actorUserId: actor.id,
    actorLabel: actor.label,
  });
}

export function describeViolations(v: Violation[]): string {
  return v.map((x) => x.message).join(" ");
}

/* ---------- Customers ---------- */

export interface ContactInput {
  firstName: string;
  lastName: string;
  email: string;
  phone?: string | null;
}

export async function upsertCustomer(exec: Exec, c: ContactInput): Promise<string> {
  const email = c.email.trim().toLowerCase();
  const [existing] = await exec
    .select({ id: schema.customers.id })
    .from(schema.customers)
    .where(sql`lower(${schema.customers.email}) = ${email}`);
  if (existing) {
    await exec
      .update(schema.customers)
      .set({ firstName: c.firstName, lastName: c.lastName, ...(c.phone ? { phone: c.phone } : {}) })
      .where(eq(schema.customers.id, existing.id));
    return existing.id;
  }
  const [row] = await exec
    .insert(schema.customers)
    .values({ firstName: c.firstName, lastName: c.lastName, email, phone: c.phone || null })
    .returning({ id: schema.customers.id });
  return row.id;
}

/* ---------- Create ---------- */

export interface PartyInput {
  /** Lead angler is anglers[0]. Use null for "TBC". */
  anglers: Array<string | null>;
  nonAnglers: Array<string | null>;
}

export interface CreateBookingInput {
  arrivalDate: string;
  bookingType: BookingType;
  contact: ContactInput;
  party: PartyInput;
  enquiryId?: string | null;
  adjustmentPence?: number;
  adjustmentReason?: string | null;
  /** Staff typed the total they're charging: the difference from the price list is stored as the adjustment. */
  agreedTotalPence?: number | null;
  foodPackages?: number;
}

async function insertParty(tx: Tx, bookingId: string, party: PartyInput) {
  const rows = [
    ...party.anglers.map((name, i) => ({
      bookingId,
      role: "angler" as const,
      isLead: i === 0,
      fullName: name?.trim() || null,
      position: i,
    })),
    ...party.nonAnglers.map((name, i) => ({
      bookingId,
      role: "non_angler" as const,
      isLead: false,
      fullName: name?.trim() || null,
      position: 100 + i,
    })),
  ];
  if (rows.length) await tx.insert(schema.passengers).values(rows);
}

export async function createBooking(
  database: Database,
  input: CreateBookingInput,
  actor: Actor,
  now: Date = new Date(),
): Promise<{ id: string; reference: string }> {
  if (input.party.anglers.length < 1) throw new BookingError("A booking needs at least one angler (the lead).");
  if (input.adjustmentPence && !input.agreedTotalPence && !input.adjustmentReason?.trim())
    throw new BookingError("Please give a reason for the price adjustment.");
  if (input.agreedTotalPence !== undefined && input.agreedTotalPence !== null && input.agreedTotalPence < 0)
    throw new BookingError("The total price can't be negative.");

  return database.transaction(async (tx) => {
    const weeks = await lockWeeks(tx, [input.arrivalDate]);
    const week = weeks.get(input.arrivalDate)!;
    if (!week.open) throw new BookingError("That week is closed. Open it in Settings first if this is intentional.");
    const season = await seasonFor(tx, week.seasonYear);

    const existing = await weekAllocations(tx, input.arrivalDate, now);
    const fit = checkFit(existing, { type: input.bookingType, anglers: input.party.anglers.length }, capacityFromSeason(season));
    if (!fit.fits) throw new BookingError(`This party doesn't fit that week. ${describeViolations(fit.violations)}`, fit.violations);

    if (input.enquiryId) {
      const [already] = await tx
        .select({ id: schema.bookings.id })
        .from(schema.bookings)
        .where(eq(schema.bookings.enquiryId, input.enquiryId));
      if (already) throw new BookingError("This enquiry has already been converted to a booking.");
    }

    const [price] = await tx
      .select()
      .from(schema.prices)
      .where(and(eq(schema.prices.seasonYear, season.year), eq(schema.prices.packageType, week.packageType)));
    if (!price) throw new BookingError("Prices for this season and package haven't been set.");

    const quoteWith = (adjustmentPence: number | undefined) =>
      calculateQuote(
        { ...price, seasonYear: season.year },
        {
          bookingType: input.bookingType,
          anglers: input.party.anglers.length,
          nonAnglers: input.party.nonAnglers.length,
          foodPackages: input.foodPackages,
          adjustmentPence,
        },
        { perAnglerPence: season.depositPerAnglerPence, perNonAnglerPence: season.depositPerNonAnglerPence },
      );
    const agreed = input.agreedTotalPence ?? null;
    const quote = agreed !== null ? quoteWith(agreed - quoteWith(0).subtotalPence) : quoteWith(input.adjustmentPence);
    const adjustmentReason =
      agreed !== null
        ? quote.adjustmentPence
          ? input.adjustmentReason?.trim() || "Price agreed with the customer"
          : null
        : input.adjustmentReason?.trim() || null;

    const today = todayIso(now);
    const balanceDue = isInsideBalanceWindow(input.arrivalDate, today, season.balanceWeeksBefore)
      ? today
      : balanceDueDate(input.arrivalDate, season.balanceWeeksBefore);

    const customerId = await upsertCustomer(tx, input.contact);

    let booking: { id: string; reference: string } | undefined;
    for (let attempt = 0; attempt < 5 && !booking; attempt++) {
      const reference = makeReference(input.arrivalDate);
      const inserted = await tx
        .insert(schema.bookings)
        .values({
          reference,
          arrivalDate: input.arrivalDate,
          bookingType: input.bookingType,
          packageType: week.packageType,
          status: "provisional",
          holdExpiresAt: holdExpiry(now, season.holdHours),
          customerId,
          enquiryId: input.enquiryId ?? null,
          quotedTotalPence: quote.totalPence,
          adjustmentPence: quote.adjustmentPence,
          adjustmentReason,
          depositDuePence: quote.depositPence,
          balanceDueOn: balanceDue,
          createdByUserId: actor.id,
        })
        .onConflictDoNothing({ target: schema.bookings.reference })
        .returning({ id: schema.bookings.id, reference: schema.bookings.reference });
      booking = inserted[0];
    }
    if (!booking) throw new BookingError("Couldn't create a booking reference. Please try again.");

    await insertParty(tx, booking.id, input.party);

    if (input.enquiryId) {
      await tx
        .update(schema.enquiries)
        .set({ status: "converted", customerId })
        .where(eq(schema.enquiries.id, input.enquiryId));
      await logActivity(tx, actor, "enquiry.converted", { enquiryId: input.enquiryId }, { reference: booking.reference });
    }
    await logActivity(tx, actor, "booking.created", { bookingId: booking.id, enquiryId: input.enquiryId ?? undefined }, {
      reference: booking.reference,
      arrivalDate: input.arrivalDate,
      bookingType: input.bookingType,
      anglers: input.party.anglers.length,
      nonAnglers: input.party.nonAnglers.length,
      totalPence: quote.totalPence,
      depositPence: quote.depositPence,
    });
    return booking;
  });
}

/* ---------- Load ---------- */

export async function getBookingForUpdate(tx: Tx, bookingId: string) {
  const [b] = await tx.select().from(schema.bookings).where(eq(schema.bookings.id, bookingId));
  if (!b) throw new BookingError("Booking not found.");
  return b;
}

function assertEditable(b: typeof schema.bookings.$inferSelect, now: Date) {
  const s = effectiveStatus(b, now);
  if (s === "cancelled") throw new BookingError("This booking is cancelled and can't be changed.");
  if (s === "completed") throw new BookingError("This trip has been completed and can't be changed.");
  return s;
}

/* ---------- Edit ---------- */

export interface UpdateBookingInput {
  arrivalDate: string;
  bookingType: BookingType;
  party: PartyInput;
}

export async function updateBooking(
  database: Database,
  bookingId: string,
  input: UpdateBookingInput,
  actor: Actor,
  now: Date = new Date(),
) {
  if (input.party.anglers.length < 1) throw new BookingError("A booking needs at least one angler (the lead).");
  return database.transaction(async (tx) => {
    const before = await getBookingForUpdate(tx, bookingId);
    const weeks = await lockWeeks(tx, [before.arrivalDate, input.arrivalDate]);
    const current = await getBookingForUpdate(tx, bookingId); // re-read after locking
    const status = assertEditable(current, now);
    if (status === "expired")
      throw new BookingError("This booking's hold has expired. Extend the hold first, which re-checks availability.");

    const target = weeks.get(input.arrivalDate)!;
    if (!target.open && input.arrivalDate !== current.arrivalDate) throw new BookingError("That week is closed.");
    const season = await seasonFor(tx, target.seasonYear);
    const existing = await weekAllocations(tx, input.arrivalDate, now);
    const fit = checkFit(
      existing,
      { id: bookingId, type: input.bookingType, anglers: input.party.anglers.length },
      capacityFromSeason(season),
      bookingId,
    );
    if (!fit.fits) throw new BookingError(`That change doesn't fit. ${describeViolations(fit.violations)}`, fit.violations);

    // Re-price (keeps any existing adjustment)
    const [price] = await tx
      .select()
      .from(schema.prices)
      .where(and(eq(schema.prices.seasonYear, season.year), eq(schema.prices.packageType, target.packageType)));
    if (!price) throw new BookingError("Prices for this season and package haven't been set.");
    const quote = calculateQuote(
      { ...price, seasonYear: season.year },
      {
        bookingType: input.bookingType,
        anglers: input.party.anglers.length,
        nonAnglers: input.party.nonAnglers.length,
        adjustmentPence: current.adjustmentPence,
      },
      { perAnglerPence: season.depositPerAnglerPence, perNonAnglerPence: season.depositPerNonAnglerPence },
    );

    const today = todayIso(now);
    await tx
      .update(schema.bookings)
      .set({
        arrivalDate: input.arrivalDate,
        bookingType: input.bookingType,
        packageType: target.packageType,
        quotedTotalPence: quote.totalPence,
        depositDuePence: quote.depositPence,
        balanceDueOn: isInsideBalanceWindow(input.arrivalDate, today, season.balanceWeeksBefore)
          ? today
          : balanceDueDate(input.arrivalDate, season.balanceWeeksBefore),
      })
      .where(eq(schema.bookings.id, bookingId));

    await tx.delete(schema.passengers).where(eq(schema.passengers.bookingId, bookingId));
    await insertParty(tx, bookingId, input.party);

    await logActivity(tx, actor, "booking.updated", { bookingId }, {
      from: { arrivalDate: current.arrivalDate, bookingType: current.bookingType, totalPence: current.quotedTotalPence },
      to: {
        arrivalDate: input.arrivalDate,
        bookingType: input.bookingType,
        anglers: input.party.anglers.length,
        nonAnglers: input.party.nonAnglers.length,
        totalPence: quote.totalPence,
      },
    });
    await recalcPaymentStatus(tx, bookingId, actor, now);
  });
}

/* ---------- Holds ---------- */

/** Extend (or reinstate) a provisional hold. Reinstating an expired hold re-checks availability. */
export async function extendHold(database: Database, bookingId: string, hours: number, actor: Actor, now: Date = new Date()) {
  if (!Number.isInteger(hours) || hours < 1 || hours > 24 * 14) throw new BookingError("Choose between 1 hour and 14 days.");
  return database.transaction(async (tx) => {
    const before = await getBookingForUpdate(tx, bookingId);
    await lockWeeks(tx, [before.arrivalDate]);
    const b = await getBookingForUpdate(tx, bookingId);
    const status = assertEditable(b, now);
    if (status !== "provisional" && status !== "expired")
      throw new BookingError("Only provisional bookings have a hold to extend.");

    if (status === "expired") {
      const [week] = await tx.select().from(schema.tripWeeks).where(eq(schema.tripWeeks.arrivalDate, b.arrivalDate));
      const season = await seasonFor(tx, week.seasonYear);
      const anglers = await anglerCount(tx, bookingId);
      const fit = checkFit(await weekAllocations(tx, b.arrivalDate, now), { type: b.bookingType, anglers }, capacityFromSeason(season));
      if (!fit.fits) throw new BookingError(`The places have gone since this hold expired. ${describeViolations(fit.violations)}`, fit.violations);
    }

    const base = status === "provisional" && b.holdExpiresAt ? b.holdExpiresAt : now;
    const newExpiry = holdExpiry(base, hours);
    await tx
      .update(schema.bookings)
      .set({ status: "provisional", holdExpiresAt: newExpiry })
      .where(eq(schema.bookings.id, bookingId));
    await logActivity(tx, actor, status === "expired" ? "booking.hold_reinstated" : "booking.hold_extended", { bookingId }, {
      hours,
      holdExpiresAt: newExpiry.toISOString(),
    });
    return newExpiry;
  });
}

async function anglerCount(exec: Exec, bookingId: string): Promise<number> {
  const [{ n }] = await exec
    .select({ n: sql<number>`count(*)::int` })
    .from(schema.passengers)
    .where(and(eq(schema.passengers.bookingId, bookingId), eq(schema.passengers.role, "angler")));
  return n;
}

/* ---------- Cancel ---------- */

export async function cancelBooking(database: Database, bookingId: string, reason: string, actor: Actor, now: Date = new Date()) {
  if (!reason.trim()) throw new BookingError("Please give a reason for cancelling.");
  return database.transaction(async (tx) => {
    const before = await getBookingForUpdate(tx, bookingId);
    await lockWeeks(tx, [before.arrivalDate]);
    const b = await getBookingForUpdate(tx, bookingId);
    assertEditable(b, now);
    await tx
      .update(schema.bookings)
      .set({ status: "cancelled", cancelledAt: now, cancellationReason: reason.trim() })
      .where(eq(schema.bookings.id, bookingId));
    await logActivity(tx, actor, "booking.cancelled", { bookingId }, { previousStatus: b.status }, reason.trim());
  });
}

/* ---------- Payments (offline, recorded by staff) ---------- */

export interface OfflinePaymentInput {
  kind: "deposit" | "balance";
  method: "bank_transfer" | "cash" | "other";
  amountPence: number;
  reference?: string | null;
  paidOn: string; // ISO date
}

export async function paymentTotals(exec: Exec, bookingId: string) {
  const [row] = await exec
    .select({
      paid: sql<number>`coalesce(sum(case when ${schema.payments.kind} = 'refund' then -${schema.payments.amountPence} else ${schema.payments.amountPence} end), 0)::int`,
    })
    .from(schema.payments)
    .where(and(eq(schema.payments.bookingId, bookingId), eq(schema.payments.status, "succeeded")));
  return { paidPence: row.paid };
}

/**
 * Move the booking along its journey based on money received:
 * provisional → confirmed once the deposit is paid, → paid_in_full once the total is paid.
 * Confirming a booking whose hold has expired re-checks availability first.
 */
async function recalcPaymentStatus(tx: Tx, bookingId: string, actor: Actor, now: Date): Promise<BookingStatus> {
  const b = await getBookingForUpdate(tx, bookingId);
  const status = effectiveStatus(b, now);
  if (status === "cancelled" || status === "completed") return status;
  const { paidPence } = await paymentTotals(tx, bookingId);

  let next: BookingStatus = b.status;
  if (paidPence >= b.quotedTotalPence && b.quotedTotalPence > 0) next = "paid_in_full";
  else if (paidPence >= b.depositDuePence && b.depositDuePence > 0) next = "confirmed";
  else if (b.status === "paid_in_full") next = "confirmed";
  if (next === b.status) return status;

  if (status === "expired" && (next === "confirmed" || next === "paid_in_full")) {
    const [week] = await tx.select().from(schema.tripWeeks).where(eq(schema.tripWeeks.arrivalDate, b.arrivalDate));
    const season = await seasonFor(tx, week.seasonYear);
    const fit = checkFit(
      await weekAllocations(tx, b.arrivalDate, now),
      { type: b.bookingType, anglers: await anglerCount(tx, bookingId) },
      capacityFromSeason(season),
    );
    if (!fit.fits) {
      await logActivity(tx, actor, "booking.late_payment_needs_review", { bookingId }, { paidPence });
      return status; // payment recorded, but booking stays expired for staff to resolve
    }
  }

  await tx
    .update(schema.bookings)
    .set({ status: next, holdExpiresAt: next === "provisional" ? b.holdExpiresAt : null })
    .where(eq(schema.bookings.id, bookingId));
  await logActivity(tx, actor, "booking.status_changed", { bookingId }, { from: status, to: next, paidPence });
  return next;
}

export interface PaymentRecordInput {
  kind: "deposit" | "balance" | "refund" | "adjustment";
  method: "stripe" | "bank_transfer" | "cash" | "other";
  amountPence: number;
  reference?: string | null;
  paidAt: Date;
  stripeCheckoutSessionId?: string | null;
  stripePaymentIntentId?: string | null;
  refundOfPaymentId?: string | null;
}

export interface PaymentRecordResult {
  paymentId: string;
  status: BookingStatus;
  needsReview: boolean;
}

/**
 * Record money received (or refunded) against a booking inside an existing transaction,
 * then move the booking along its journey. Used for bank/cash entries by staff and for
 * Stripe payments from the webhook, so both follow exactly the same rules.
 */
export async function recordPaymentInTx(
  tx: Tx,
  bookingId: string,
  input: PaymentRecordInput,
  actor: Actor,
  now: Date,
): Promise<PaymentRecordResult> {
  if (!Number.isInteger(input.amountPence) || input.amountPence <= 0) throw new BookingError("Enter an amount above £0.");
  const before = await getBookingForUpdate(tx, bookingId);
  await lockWeeks(tx, [before.arrivalDate]);
  const b = await getBookingForUpdate(tx, bookingId);
  // Card money has already been taken by the time Stripe tells us, so it is always
  // recorded — on a cancelled booking it is flagged for staff to refund or rebook.
  const onCancelled = b.status === "cancelled" && input.kind !== "refund";
  if (onCancelled && input.method !== "stripe")
    throw new BookingError("This booking is cancelled. Payments can't be recorded against it.");
  const lateForHold = effectiveStatus(b, now) === "expired";

  const [payment] = await tx
    .insert(schema.payments)
    .values({
      bookingId,
      kind: input.kind,
      method: input.method,
      status: "succeeded",
      amountPence: input.amountPence,
      reference: input.reference?.trim() || null,
      paidAt: input.paidAt,
      stripeCheckoutSessionId: input.stripeCheckoutSessionId ?? null,
      stripePaymentIntentId: input.stripePaymentIntentId ?? null,
      refundOfPaymentId: input.refundOfPaymentId ?? null,
      recordedByUserId: actor.id,
    })
    .returning({ id: schema.payments.id });
  await logActivity(tx, actor, input.kind === "refund" ? "payment.refunded" : "payment.recorded", { bookingId }, {
    kind: input.kind,
    method: input.method,
    amountPence: input.amountPence,
    reference: input.reference ?? null,
    paidOn: input.paidAt.toISOString().slice(0, 10),
  });
  const status = await recalcPaymentStatus(tx, bookingId, actor, now);
  const needsReview = onCancelled || (input.kind !== "refund" && lateForHold && status === "expired");
  if (onCancelled) await logActivity(tx, actor, "booking.payment_on_cancelled", { bookingId }, { amountPence: input.amountPence });
  if (needsReview) await tx.update(schema.payments).set({ needsReview: true }).where(eq(schema.payments.id, payment.id));
  return { paymentId: payment.id, status, needsReview };
}

export async function recordOfflinePayment(
  database: Database,
  bookingId: string,
  input: OfflinePaymentInput,
  actor: Actor,
  now: Date = new Date(),
): Promise<{ status: BookingStatus; needsReview: boolean }> {
  return database.transaction(async (tx) => {
    const r = await recordPaymentInTx(
      tx,
      bookingId,
      {
        kind: input.kind,
        method: input.method,
        amountPence: input.amountPence,
        reference: input.reference,
        paidAt: new Date(`${input.paidOn}T12:00:00Z`),
      },
      actor,
      now,
    );
    return { status: r.status, needsReview: r.needsReview };
  });
}

/* ---------- Notes ---------- */

export async function addBookingNote(database: Database, bookingId: string, note: string, actor: Actor) {
  if (!note.trim()) throw new BookingError("The note is empty.");
  await logActivity(database, actor, "note", { bookingId }, undefined, note.trim());
}
