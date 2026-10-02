"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/db";
import type { ActionState } from "@/lib/action-state";
import { requireUser } from "@/lib/auth/session";
import { getWooSettings, matchOrderToBooking, newWebhookSecret, saveWooSettings, setPrepared } from "./service";

export async function saveWooSettingsAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireUser(["admin"]);
  const existing = await getWooSettings(db());
  const secret = fd.get("regenerate") === "on" || !existing?.secret ? newWebhookSecret() : existing.secret;
  await saveWooSettings(db(), { enabled: fd.get("enabled") === "on", secret }, { id: user.id, label: user.email });
  revalidatePath("/settings/bait");
  return {
    ok: true,
    message: secret !== existing?.secret ? "Saved with a new secret — paste it into the WooCommerce webhook." : "Saved.",
  };
}

export async function matchOrderAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireUser(["admin", "staff"]);
  const orderId = String(fd.get("orderId") ?? "");
  const reference = String(fd.get("reference") ?? "").trim() || null;
  try {
    await matchOrderToBooking(db(), orderId, reference, user.email);
  } catch (e) {
    return { ok: false, message: (e as Error).message };
  }
  revalidatePath("/bait");
  return { ok: true, message: reference ? "Matched." : "Unmatched." };
}

export async function setPreparedAction(orderId: string, prepared: boolean): Promise<ActionState> {
  const user = await requireUser(["admin", "staff", "bailiff"]);
  await setPrepared(db(), orderId, prepared, user.name || user.email);
  revalidatePath("/bait");
  return { ok: true };
}
