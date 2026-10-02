"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/db";
import type { ActionState } from "@/lib/action-state";
import { requireUser } from "@/lib/auth/session";
import { saveBusinessDetails, validateBusinessDetails } from "./settings";

export async function saveBusinessDetailsAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireUser(["admin"]);
  try {
    await saveBusinessDetails(db(), validateBusinessDetails(Object.fromEntries(fd) as Record<string, string>), { id: user.id, label: user.email });
  } catch (e) {
    return { ok: false, message: (e as Error).message };
  }
  revalidatePath("/settings/documents");
  return { ok: true, message: "Saved. New PDFs use these details straight away." };
}
