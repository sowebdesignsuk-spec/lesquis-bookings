"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { db } from "@/db";
import type { ActionState } from "@/lib/action-state";
import { BookingError, paymentTotals } from "@/lib/bookings/service";
import { createPaymentRequest, owedFor } from "@/lib/payments/service";
import { consumePortalLink, issuePortalLink } from "./links";
import { addCustomerRequest, portalBooking, updatePartyNames } from "./service";
import { createPortalSession, destroyPortalSession, requireCustomer } from "./session";

async function baseUrl() {
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  return `${host.startsWith("localhost") ? "http" : "https"}://${host}`;
}

const fail = (e: unknown): ActionState => {
  if (e instanceof BookingError) return { ok: false, message: e.message };
  console.error(e);
  return { ok: false, message: "Something went wrong. Please try again or call us on +44 (0)7711 594854." };
};

/** Portal sign-in: same answer whether or not we know the address. */
export async function requestPortalLinkAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const parsed = z.email().safeParse(String(fd.get("email") ?? "").trim());
  if (!parsed.success) return { ok: false, message: "Please enter a valid email address." };
  const r = await issuePortalLink(db(), parsed.data, { invited: false, baseUrl: await baseUrl() });
  const generic = "If that email address is on a Les Quis booking, we've sent you a link to view it.";
  switch (r.status) {
    case "screen":
      return { ok: true, message: "Email isn't set up on this preview, so here's your link:", copy: r.link };
    case "rate-limited":
      return { ok: false, message: "We've sent several links already. Please check your inbox (and spam folder)." };
    case "unavailable":
      return { ok: false, message: "We can't send sign-in emails right now. Please call us on +44 (0)7711 594854." };
    default:
      return { ok: true, message: generic };
  }
}

export async function confirmPortalSignIn(fd: FormData): Promise<void> {
  const token = String(fd.get("token") ?? "");
  const customer = token ? await consumePortalLink(db(), token) : null;
  if (!customer) redirect("/my/login?error=expired");
  await createPortalSession(customer.id);
  redirect("/my");
}

export async function signOutPortal(): Promise<void> {
  await destroyPortalSession();
  redirect("/my/login");
}

export async function savePartyNamesAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const customer = await requireCustomer();
  const bookingId = String(fd.get("bookingId"));
  const names: Record<string, string> = {};
  for (const [k, v] of fd.entries()) if (k.startsWith("name:")) names[k.slice(5)] = String(v);
  try {
    const changed = await updatePartyNames(db(), customer, bookingId, names);
    revalidatePath(`/my/bookings/${bookingId}`);
    return { ok: true, message: changed ? "Names saved — thank you." : "No changes to save." };
  } catch (e) {
    return fail(e);
  }
}

export async function sendRequestAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const customer = await requireCustomer();
  const bookingId = String(fd.get("bookingId"));
  try {
    await addCustomerRequest(db(), customer, bookingId, String(fd.get("message") ?? ""));
    revalidatePath(`/my/bookings/${bookingId}`);
    return { ok: true, message: "Thanks — we've got your request and will be in touch." };
  } catch (e) {
    return fail(e);
  }
}

/** "Pay now" from the portal: make a fresh payment link for what's owed and go to it. */
export async function payFromPortalAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const customer = await requireCustomer();
  const bookingId = String(fd.get("bookingId"));
  let token: string;
  try {
    const data = await portalBooking(db(), customer.id, bookingId);
    if (!data) throw new BookingError("Booking not found.");
    const { paidPence } = await paymentTotals(db(), bookingId);
    const kind = owedFor("deposit", data.booking, paidPence) > 0 ? "deposit" : "balance";
    ({ token } = await createPaymentRequest(db(), bookingId, kind, { id: null, label: `customer: ${customer.email}` }));
  } catch (e) {
    return fail(e);
  }
  redirect(`/pay/${token}`);
}
