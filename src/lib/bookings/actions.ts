"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { db } from "@/db";
import type { ActionState } from "@/lib/action-state";
import { requireUser } from "@/lib/auth/session";
import { poundsToPence } from "@/lib/settings/season-setup";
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
const bookingType = z.enum(["draw", "bay", "elf_exclusive", "bay_exclusive"]);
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
  adjustment: z.string().optional(),
  adjustmentReason: z.string().trim().optional(),
});

export async function createBookingAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireUser([...BOOKING_ROLES]);
  const parsed = createSchema.safeParse(Object.fromEntries(fd));
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message };
  const v = parsed.data;

  let adjustmentPence = 0;
  const adj = v.adjustment?.trim() ?? "";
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
      },
      actorOf(user),
    ));
  } catch (e) {
    return fail(e);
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
