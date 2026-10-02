"use server";

import { redirect } from "next/navigation";
import { db } from "@/db";
import { BookingError } from "@/lib/bookings/service";
import { reportBankTransfer, startCheckout } from "@/lib/payments/service";
import { getPaymentSettings, type PayChoice } from "@/lib/payments/settings";
import { appUrl, getStripe } from "@/lib/payments/stripe";

export interface PayState {
  error?: string;
  reported?: boolean;
}

const choiceOf = (fd: FormData): PayChoice => (fd.get("choice") === "full" ? "full" : "deposit");

/** Customer clicks "Pay by card": create a fresh Stripe Checkout and send them there. */
export async function payByCard(_prev: PayState, fd: FormData): Promise<PayState> {
  const token = String(fd.get("token") ?? "");
  const stripe = getStripe();
  if (!stripe) return { error: "Card payments aren't available. Please pay by bank transfer." };
  let url: string;
  try {
    const { cardMode } = await getPaymentSettings(db());
    url = await startCheckout(db(), stripe, token, appUrl(), choiceOf(fd), cardMode);
  } catch (e) {
    if (e instanceof BookingError) return { error: e.message };
    console.error("[pay] checkout failed", e);
    return { error: "We couldn't open the secure payment page. Please try again in a moment." };
  }
  redirect(url);
}

/** Customer clicks "I've sent the bank transfer". */
export async function reportTransfer(_prev: PayState, fd: FormData): Promise<PayState> {
  const token = String(fd.get("token") ?? "");
  try {
    await reportBankTransfer(db(), token, choiceOf(fd));
  } catch (e) {
    if (e instanceof BookingError) return { error: e.message };
    console.error("[pay] transfer report failed", e);
    return { error: "Something went wrong. Please call us on +44 (0)7711 594854." };
  }
  redirect(`/pay/${encodeURIComponent(token)}?sent=1`);
}
