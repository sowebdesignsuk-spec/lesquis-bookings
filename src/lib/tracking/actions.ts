"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/db";
import type { ActionState } from "@/lib/action-state";
import { requireUser } from "@/lib/auth/session";
import { buildUserData, getMetaSettings, saveMetaSettings, sendMetaEvents, validateMetaSettings } from "./meta";

export async function saveMetaSettingsAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireUser(["admin"]);
  try {
    const existing = await getMetaSettings(db());
    const value = validateMetaSettings(Object.fromEntries(fd) as Record<string, string>, existing);
    await saveMetaSettings(db(), value, { id: user.id, label: user.email });
    revalidatePath("/settings/facebook");
    revalidatePath("/widget");
    return {
      ok: true,
      message: value.enabled
        ? value.testEventCode
          ? "Saved. Tracking is on in test mode: events only show under Test events in Meta."
          : "Saved. Tracking is on."
        : "Saved. Tracking is off.",
    };
  } catch (e) {
    return { ok: false, message: (e as Error).message };
  }
}

/** Sends one "Lead" with the test event code, so it shows in Events Manager → Test events only. */
export async function sendMetaTestEventAction(): Promise<ActionState> {
  await requireUser(["admin"]);
  const settings = await getMetaSettings(db());
  if (!settings) return { ok: false, message: "Save your Pixel ID and access token first." };
  if (!settings.testEventCode)
    return { ok: false, message: "Add a test event code first (Events Manager → Test events), so the test isn't counted as a real lead." };
  const r = await sendMetaEvents(settings, [
    {
      event_name: "Lead",
      event_time: Math.floor(Date.now() / 1000),
      event_id: `test-${Date.now()}`,
      action_source: "website",
      event_source_url: "https://www.lesquis.com/",
      user_data: buildUserData({ email: "test@lesquis.com" }),
      custom_data: { currency: "GBP", content_name: "Test enquiry from Les Quis Bookings" },
    },
  ]);
  return r.ok
    ? { ok: true, message: `Meta received ${r.received ?? 1} test event. Check Events Manager → Test events.` }
    : { ok: false, message: `Meta said: ${r.error}` };
}

export async function saveGa4SettingsAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireUser(["admin"]);
  const { getGa4Settings, saveGa4Settings, validateGa4Settings } = await import("./ga4");
  try {
    const value = validateGa4Settings(Object.fromEntries(fd) as Record<string, string>, await getGa4Settings(db()));
    await saveGa4Settings(db(), value, { id: user.id, label: user.email });
    revalidatePath("/settings/google");
    revalidatePath("/widget");
    return { ok: true, message: value.enabled ? "Saved. Google Analytics tracking is on." : "Saved. Google Analytics tracking is off." };
  } catch (e) {
    return { ok: false, message: (e as Error).message };
  }
}

/** Checks the ID and secret with Google's validation server (nothing is recorded in GA). */
export async function checkGa4Action(): Promise<ActionState> {
  await requireUser(["admin"]);
  const { getGa4Settings, sendGa4 } = await import("./ga4");
  const s = await getGa4Settings(db());
  if (!s) return { ok: false, message: "Save the Measurement ID and API secret first." };
  const r = await sendGa4(s, "123456789.1700000000", [{ name: "generate_lead", params: { currency: "GBP", value: 1 } }], { debug: true });
  return r.ok
    ? { ok: true, message: "Google accepted the test event. Real enquiries will appear in GA4 within a day (Realtime shows them sooner)." }
    : { ok: false, message: `Google said: ${r.error}` };
}
