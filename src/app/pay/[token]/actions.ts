"use server";

import { redirect } from "next/navigation";
import { db } from "@/db";
import { BookingError } from "@/lib/bookings/service";
import { startCheckout } from "@/lib/payments/service";
import { appUrl, getStripe } from "@/lib/payments/stripe";

export interface PayState {
  error?: string;
}

/** Customer clicks "Pay by card": create a fresh Stripe Checkout and send them there. */
export async function payByCard(_prev: PayState, fd: FormData): Promise<PayState> {
  const token = String(fd.get("token") ?? "");
  const stripe = getStripe();
  if (!stripe) return { error: "Card payments aren't available yet. Please pay by bank transfer or call us." };
  let url: string;
  try {
    url = await startCheckout(db(), stripe, token, appUrl());
  } catch (e) {
    if (e instanceof BookingError) return { error: e.message };
    console.error("[pay] checkout failed", e);
    return { error: "We couldn't open the secure payment page. Please try again in a moment." };
  }
  redirect(url);
}
