"use server";

import { eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db, schema } from "@/db";
import type { ActionState } from "@/lib/action-state";
import { requireUser } from "@/lib/auth/session";
import { getAutomationSettings } from "@/lib/automations/settings";
import { deliver } from "@/lib/email/booking-emails";
import { postTripEmail } from "@/lib/email/templates";
import { dateLong } from "@/lib/format";
import { appUrl } from "@/lib/payments/stripe";
import { createRebookOffer } from "./service";

/** Staff send (or copy) a "same week next year?" link for a past booking. */
export async function sendRebookOfferAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireUser(["admin", "staff"]);
  const bookingId = String(fd.get("bookingId"));
  const database = db();
  const offer = await createRebookOffer(database, bookingId);
  if (!offer.token) return { ok: false, message: "This customer has already asked to rebook." };
  const link = `${appUrl()}/rebook/${offer.token}`;
  const actor = { id: user.id, label: user.email };
  await database.insert(schema.activity).values({
    action: "booking.rebook_offered",
    bookingId,
    details: { arrivalDate: offer.arrivalDate, emailed: fd.get("send") === "email" },
    actorUserId: user.id,
    actorLabel: user.email,
  });
  revalidatePath(`/bookings/${bookingId}`);
  if (fd.get("send") !== "email") return { ok: true, message: "Link ready. Send it by text or WhatsApp:", copy: link };
  const [row] = await database
    .select({ customer: schema.customers })
    .from(schema.bookings)
    .innerJoin(schema.customers, eq(schema.bookings.customerId, schema.customers.id))
    .where(eq(schema.bookings.id, bookingId));
  const { reviewUrl } = await getAutomationSettings(database);
  const mail = postTripEmail({ firstName: row.customer.firstName, reviewUrl, rebook: { link, arrival: dateLong(offer.arrivalDate) } });
  const r = await deliver(database, bookingId, "rebook_offer", { to: row.customer.email, ...mail }, actor);
  return r.sent
    ? { ok: true, message: `Emailed to ${row.customer.email}.` }
    : { ok: false, message: "Email isn't set up, so it wasn't sent. Copy the link instead:", copy: link };
}
