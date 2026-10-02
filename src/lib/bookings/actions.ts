"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { later } from "@/lib/later";
import { z } from "zod";
import { db } from "@/db";
import type { ActionState } from "@/lib/action-state";
import { requireUser } from "@/lib/auth/session";
import { poundsToPence } from "@/lib/settings/season-setup";
import { trackBookingConfirmedEverywhere } from "@/lib/tracking";
import {
  addBookingNote,
  BookingError,
  cancelBooking,
  createBooking,
  extendHold,
  recordOfflinePayment,
  updateBooking,
} from "./service";

const BOOKING_ROLES = ["admin", "staff"] as const;
const bookingType = z.enum(["draw", "bay", "elf", "elf_exclusive", "bay_exclusive"]);
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose a date.");

function partyFrom(fd: FormData) {
  const names = (key: string) => fd.getAll(key).map((v) => String(v).trim() || null);
  return { anglers: names("angler"), nonAnglers: names("nonAngler") };
}

function fail(e: unknown): ActionState {
  if (e instanceof BookingError) return { ok: false, message: e.message };
  console.error(e);
  return { ok: false, message: "Something went wrong. Please try again." };
}

const actorOf = (u: { id: string; email: string }) => ({ id: u.id, label: u.email });

/* ---------- Create ---------- */

const createSchema = z.object({
  enquiryId: z.string().uuid().optional().or(z.literal("")),
  arrivalDate: isoDate,
  bookingType,
  firstName: z.string().trim().min(1, "Enter the lead contact's first name."),
  lastName: z.string().trim().min(1, "Enter the lead contact's last name."),
  email: z.email("Enter a valid email address."),
  phone: z.string().trim().optional(),
  pricing: z.enum(["list", "adjust", "total"]).optional(),
  adjustment: z.string().optional(),
  adjustmentReason: z.string().trim().optional(),
  agreedTotal: z.string().optional(),
});

export async function createBookingAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireUser([...BOOKING_ROLES]);
  const parsed = createSchema.safeParse(Object.fromEntries(fd));
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message };
  const v = parsed.data;

  const mode = v.pricing ?? (v.adjustment?.trim() ? "adjust" : "list");
  let adjustmentPence = 0;
  let agreedTotalPence: number | null = null;
  if (mode === "total") {
    agreedTotalPence = poundsToPence((v.agreedTotal ?? "").replace(/[£,\s]/g, ""));
    if (agreedTotalPence === null) return { ok: false, message: "Enter the total price in pounds, e.g. 1750." };
  }
  const adj = mode === "adjust" ? (v.adjustment?.trim() ?? "") : "";
  if (adj && adj !== "0") {
    const negative = adj.startsWith("-");
    const pence = poundsToPence(adj.replace(/^[-+]/, ""));
    if (pence === null) return { ok: false, message: "Enter the adjustment in pounds, e.g. -50 for a £50 discount." };
    adjustmentPence = negative ? -pence : pence;
  }

  let id: string;
  try {
    ({ id } = await createBooking(
      db(),
      {
        arrivalDate: v.arrivalDate,
        bookingType: v.bookingType,
        contact: { firstName: v.firstName, lastName: v.lastName, email: v.email, phone: v.phone },
        party: partyFrom(fd),
        enquiryId: v.enquiryId || null,
        adjustmentPence,
        adjustmentReason: v.adjustmentReason,
        agreedTotalPence,
      },
      actorOf(user),
    ));
  } catch (e) {
    return fail(e);
  }
  // Every new booking is set up for the customer portal automatically: email the lead
  // contact a sign-in link (best effort — the booking is already saved).
  try {
    const { issuePortalLink } = await import("@/lib/portal/links");
    const r = await issuePortalLink(db(), v.email, { invited: true });
    if (r.status === "sent") {
      const { schema } = await import("@/db");
      await db().insert(schema.activity).values({
        action: "customer.portal_invited",
        bookingId: id,
        details: { to: v.email, emailed: true, automatic: true },
        actorUserId: user.id,
        actorLabel: user.email,
      });
    }
  } catch (e) {
    console.error("[portal] automatic invite failed", e);
  }
  redirect(`/bookings/${id}?created=1`);
}

/* ---------- Edit ---------- */

export async function updateBookingAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireUser([...BOOKING_ROLES]);
  const parsed = z
    .object({ bookingId: z.uuid(), arrivalDate: isoDate, bookingType })
    .safeParse(Object.fromEntries(fd));
  if (!parsed.success) return { ok: false, message: "Check the booking details." };
  try {
    await updateBooking(
      db(),
      parsed.data.bookingId,
      { arrivalDate: parsed.data.arrivalDate, bookingType: parsed.data.bookingType, party: partyFrom(fd) },
      actorOf(user),
    );
  } catch (e) {
    return fail(e);
  }
  revalidatePath(`/bookings/${parsed.data.bookingId}`);
  return { ok: true, message: "Booking updated." };
}

export async function extendHoldAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireUser([...BOOKING_ROLES]);
  const bookingId = String(fd.get("bookingId"));
  const hours = Number(fd.get("hours"));
  try {
    await extendHold(db(), bookingId, hours, actorOf(user));
  } catch (e) {
    return fail(e);
  }
  revalidatePath(`/bookings/${bookingId}`);
  return { ok: true, message: "Hold extended." };
}

export async function cancelBookingAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireUser([...BOOKING_ROLES]);
  const bookingId = String(fd.get("bookingId"));
  if (fd.get("confirm") !== "on") return { ok: false, message: "Tick the box to confirm the cancellation." };
  try {
    await cancelBooking(db(), bookingId, String(fd.get("reason") ?? ""), actorOf(user));
  } catch (e) {
    return fail(e);
  }
  revalidatePath(`/bookings/${bookingId}`);
  return { ok: true, message: "Booking cancelled and its places released." };
}

/* ---------- Payments ---------- */

const paymentSchema = z.object({
  bookingId: z.uuid(),
  kind: z.enum(["deposit", "balance"]),
  method: z.enum(["bank_transfer", "cash", "other"]),
  amount: z.string(),
  reference: z.string().trim().max(120).optional(),
  paidOn: isoDate,
});

export async function recordPaymentAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireUser([...BOOKING_ROLES]);
  const parsed = paymentSchema.safeParse(Object.fromEntries(fd));
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "Check the payment details." };
  const amountPence = poundsToPence(parsed.data.amount);
  if (!amountPence) return { ok: false, message: "Enter the amount in pounds, e.g. 500." };
  let result;
  try {
    result = await recordOfflinePayment(
      db(),
      parsed.data.bookingId,
      { ...parsed.data, amountPence },
      actorOf(user),
    );
  } catch (e) {
    return fail(e);
  }
  revalidatePath(`/bookings/${parsed.data.bookingId}`);
  // Facebook "Purchase" if this confirmed a booking that came from an ad (no-op otherwise).
  later(() => trackBookingConfirmedEverywhere(db(), parsed.data.bookingId));
  if (result.needsReview)
    return {
      ok: false,
      message: "Payment recorded, but the hold had expired and the places have gone. This booking needs review.",
    };
  return { ok: true, message: "Payment recorded." };
}

export async function addBookingNoteAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireUser(["admin", "staff", "bailiff"]);
  const bookingId = String(fd.get("bookingId"));
  try {
    await addBookingNote(db(), bookingId, String(fd.get("note") ?? ""), actorOf(user));
  } catch (e) {
    return fail(e);
  }
  revalidatePath(`/bookings/${bookingId}`);
  return { ok: true, message: "Note added." };
}

/* ---------- Payment links, emails and refunds (Phase 4) ---------- */

export async function sendPaymentLinkAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireUser([...BOOKING_ROLES]);
  const bookingId = String(fd.get("bookingId"));
  const kind = fd.get("kind") === "balance" ? "balance" : "deposit";
  const email = fd.get("send") !== "copy";
  try {
    const { sendPaymentRequest } = await import("@/lib/email/booking-emails");
    const r = await sendPaymentRequest(db(), bookingId, kind, actorOf(user), { email });
    revalidatePath(`/bookings/${bookingId}`);
    if (!email) return { ok: true, message: "New payment link created. Copy it into a text, WhatsApp or email:", copy: r.link };
    return r.sent
      ? { ok: true, message: `Payment link emailed to the customer.`, copy: r.link }
      : { ok: false, message: `Email isn't set up yet, so it wasn't sent. Copy the link and send it yourself:`, copy: r.link };
  } catch (e) {
    return fail(e);
  }
}

export async function sendConfirmationAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireUser([...BOOKING_ROLES]);
  const bookingId = String(fd.get("bookingId"));
  try {
    const { sendBookingConfirmation } = await import("@/lib/email/booking-emails");
    const r = await sendBookingConfirmation(db(), bookingId, actorOf(user));
    revalidatePath(`/bookings/${bookingId}`);
    return r.sent ? { ok: true, message: "Booking details emailed to the customer." } : { ok: false, message: r.error ?? "Email isn't set up yet." };
  } catch (e) {
    return fail(e);
  }
}

export async function refundAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireUser(["admin"]);
  const paymentId = String(fd.get("paymentId"));
  const amountPence = poundsToPence(String(fd.get("amount") ?? ""));
  if (!amountPence) return { ok: false, message: "Enter the refund amount in pounds." };
  if (fd.get("confirm") !== "on") return { ok: false, message: "Tick the box to confirm the refund." };
  try {
    const { refundPayment } = await import("@/lib/payments/service");
    const { getStripe } = await import("@/lib/payments/stripe");
    const r = await refundPayment(db(), getStripe(), paymentId, amountPence, String(fd.get("reason") ?? ""), actorOf(user));
    revalidatePath(`/bookings/${r.bookingId}`);
    return { ok: true, message: "Refund recorded." };
  } catch (e) {
    return fail(e);
  }
}

/* ---------- Customer portal (Phase 5) ---------- */

export async function inviteToPortalAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireUser([...BOOKING_ROLES]);
  const bookingId = String(fd.get("bookingId"));
  const email = String(fd.get("email") ?? "");
  const { issuePortalLink } = await import("@/lib/portal/links");
  const r = await issuePortalLink(db(), email, { invited: true });
  const { schema } = await import("@/db");
  if (r.status === "sent" || r.status === "screen")
    await db().insert(schema.activity).values({
      action: "customer.portal_invited",
      bookingId,
      details: { to: email, emailed: r.status === "sent" },
      actorUserId: user.id,
      actorLabel: user.email,
    });
  revalidatePath(`/bookings/${bookingId}`);
  switch (r.status) {
    case "sent":
      return { ok: true, message: "Portal link emailed to the customer (valid for 24 hours)." };
    case "screen":
      return { ok: false, message: "Email isn't set up, so it wasn't sent. Copy this one-time link for the customer:", copy: r.link };
    case "rate-limited":
      return { ok: false, message: "Several links were sent recently. Please wait a few minutes." };
    case "no-account":
      return { ok: false, message: "No customer record matches this booking's email." };
    default:
      return { ok: false, message: "Email isn't set up yet, so the customer can't be sent a link." };
  }
}

export async function resolveRequestAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireUser([...BOOKING_ROLES]);
  try {
    const { resolveCustomerRequest } = await import("@/lib/portal/service");
    const bookingId = await resolveCustomerRequest(db(), String(fd.get("requestId")), actorOf(user));
    revalidatePath(`/bookings/${bookingId}`);
    return { ok: true, message: "Marked as done." };
  } catch (e) {
    return fail(e);
  }
}

/* ---------- Bank transfers ---------- */

export async function confirmTransferAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireUser([...BOOKING_ROLES]);
  const amountPence = poundsToPence(String(fd.get("amount") ?? ""));
  if (!amountPence) return { ok: false, message: "Enter the amount that arrived, in pounds." };
  const paidOn = String(fd.get("paidOn") ?? "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(paidOn)) return { ok: false, message: "Choose the date it arrived." };
  try {
    const { confirmBankTransfer } = await import("@/lib/payments/service");
    const r = await confirmBankTransfer(db(), String(fd.get("requestId")), amountPence, paidOn, actorOf(user));
    const { sendPaymentReceipt } = await import("@/lib/email/booking-emails");
    const mail = await sendPaymentReceipt(db(), r.bookingId, amountPence, actorOf(user)).catch(() => ({ sent: false }));
    revalidatePath(`/bookings/${r.bookingId}`);
    revalidatePath("/");
    later(() => trackBookingConfirmedEverywhere(db(), r.bookingId));
    if (r.needsReview) return { ok: false, message: "Recorded, but the hold had expired and the places have gone. This booking needs review." };
    return { ok: true, message: `Payment recorded${mail.sent ? " and receipt emailed" : ""}.` };
  } catch (e) {
    return fail(e);
  }
}

export async function dismissTransferAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireUser([...BOOKING_ROLES]);
  try {
    const { dismissBankTransfer } = await import("@/lib/payments/service");
    const bookingId = await dismissBankTransfer(db(), String(fd.get("requestId")), actorOf(user));
    revalidatePath(`/bookings/${bookingId}`);
    revalidatePath("/");
    return { ok: true, message: "Cleared. Contact the customer if the money doesn't arrive." };
  } catch (e) {
    return fail(e);
  }
}
