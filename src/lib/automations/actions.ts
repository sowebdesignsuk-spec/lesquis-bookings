"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/db";
import type { ActionState } from "@/lib/action-state";
import { requireUser } from "@/lib/auth/session";
import { saveAutomationSettings, validateAutomationSettings } from "./settings";

export async function saveAutomationSettingsAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireUser(["admin"]);
  try {
    const value = validateAutomationSettings(Object.fromEntries(fd) as Record<string, string>);
    await saveAutomationSettings(db(), value, { id: user.id, label: user.email });
  } catch (e) {
    return { ok: false, message: (e as Error).message };
  }
  revalidatePath("/settings/emails");
  return { ok: true, message: "Saved. Changes apply from the next morning run." };
}
