/** Send conversion events to every ad/analytics platform that's switched on. Never throws. */
import type { Database } from "@/db";
import { isStaging } from "@/lib/env";
import { trackGa4Lead, trackGa4Purchase } from "./ga4";
import { trackBookingConfirmed, trackLead } from "./meta";

export async function trackLeadEverywhere(
  db: Database,
  enquiryId: string,
  ctx: { ip?: string | null; userAgent?: string | null; estimatePence?: number | null },
) {
  if (isStaging()) return; // never send test enquiries to Meta or Google
  await Promise.all([trackLead(db, enquiryId, ctx), trackGa4Lead(db, enquiryId, ctx)]);
}

export async function trackBookingConfirmedEverywhere(db: Database, bookingId: string) {
  if (isStaging()) return;
  await Promise.all([trackBookingConfirmed(db, bookingId), trackGa4Purchase(db, bookingId)]);
}
