/** Booking lifecycle statuses and which of them use capacity. */

export type BookingStatus =
  | "provisional"
  | "confirmed"
  | "paid_in_full"
  | "completed"
  | "cancelled"
  | "expired";

export const BOOKING_STATUSES: readonly BookingStatus[] = [
  "provisional",
  "confirmed",
  "paid_in_full",
  "completed",
  "cancelled",
  "expired",
] as const;

/** Default provisional hold: 48 hours (agreed 2 October 2026). */
export const DEFAULT_HOLD_HOURS = 48;

export interface StatusInput {
  status: BookingStatus;
  holdExpiresAt: Date | null;
}

/**
 * Does this booking currently use places?
 * Hold expiry is evaluated at read time from `holdExpiresAt`, so availability
 * is correct even if the expiry job has not yet run.
 */
export function usesCapacity(b: StatusInput, now: Date = new Date()): boolean {
  switch (b.status) {
    case "confirmed":
    case "paid_in_full":
    case "completed":
      return true;
    case "provisional":
      // A provisional booking without a deadline is treated as holding places
      // until staff review it — never silently released.
      return b.holdExpiresAt === null || b.holdExpiresAt.getTime() > now.getTime();
    default:
      return false;
  }
}

/** Status as staff should see it right now (an elapsed hold displays as expired). */
export function effectiveStatus(b: StatusInput, now: Date = new Date()): BookingStatus {
  if (b.status === "provisional" && b.holdExpiresAt && b.holdExpiresAt.getTime() <= now.getTime()) {
    return "expired";
  }
  return b.status;
}

export function holdExpiry(from: Date, hours: number = DEFAULT_HOLD_HOURS): Date {
  return new Date(from.getTime() + hours * 60 * 60 * 1000);
}
