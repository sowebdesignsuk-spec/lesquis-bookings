/** Shared labels and formatting for the staff screens (UK English, GBP, UK dates). */
import type { BookingType } from "@/lib/capacity/engine";
import type { BookingStatus } from "@/lib/capacity/status";

export const BOOKING_TYPE_LABELS: Record<BookingType, string> = {
  draw: "Draw (Old / Long / Elf)",
  bay: "Bay",
  elf: "Elf",
  elf_exclusive: "Elf exclusive",
  bay_exclusive: "Bay exclusive",
};

export const LAKE_PREFERENCE_LABELS = {
  ...BOOKING_TYPE_LABELS,
  no_preference: "No preference",
} as const;

export const STATUS_LABELS: Record<BookingStatus, string> = {
  provisional: "Provisional",
  confirmed: "Confirmed",
  paid_in_full: "Paid in full",
  completed: "Completed",
  cancelled: "Cancelled",
  expired: "Hold expired",
};

export const STATUS_TONES: Record<BookingStatus, string> = {
  provisional: "bg-warn/10 text-warn",
  confirmed: "bg-brand/10 text-brand",
  paid_in_full: "bg-ok/10 text-ok",
  completed: "bg-canvas text-muted",
  cancelled: "bg-accent/10 text-accent",
  expired: "bg-accent/10 text-accent",
};

export const ENQUIRY_STATUS_LABELS = {
  new: "New",
  contacted: "Contacted",
  waiting_for_customer: "Waiting for customer",
  waitlist: "Waitlist",
  converted: "Converted",
  closed: "Closed",
} as const;

export type EnquiryStatus = keyof typeof ENQUIRY_STATUS_LABELS;

export const ENQUIRY_STATUS_TONES: Record<EnquiryStatus, string> = {
  new: "bg-accent/10 text-accent",
  contacted: "bg-brand/10 text-brand",
  waiting_for_customer: "bg-warn/10 text-warn",
  waitlist: "bg-warn/10 text-warn",
  converted: "bg-ok/10 text-ok",
  closed: "bg-canvas text-muted",
};

export function money(pence: number): string {
  return new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP" }).format(pence / 100);
}

/** "Sat 15 May 2027" from an ISO date. */
export function dateLong(iso: string): string {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}

/** "15 May" from an ISO date. */
export function dateShort(iso: string): string {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
}

export function dateTime(d: Date): string {
  return d.toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Europe/London",
  });
}

/** "in 5h", "in 2d", "3h ago" */
export function relative(d: Date, now: Date = new Date()): string {
  const mins = Math.round((d.getTime() - now.getTime()) / 60000);
  const abs = Math.abs(mins);
  if (abs < 1) return "just now";
  const text = abs < 60 ? `${abs}m` : abs < 48 * 60 ? `${Math.round(abs / 60)}h` : `${Math.round(abs / 1440)}d`;
  return mins >= 0 ? `in ${text}` : `${text} ago`;
}

export function fullName(p: { firstName: string; lastName: string }): string {
  return `${p.firstName} ${p.lastName}`.trim();
}

/** plural(1, "angler") → "1 angler"; plural(2, "non-angler") → "2 non-anglers" */
export function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? "" : "s"}`;
}
