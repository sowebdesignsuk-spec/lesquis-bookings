"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/db";
import type { ActionState } from "@/lib/action-state";
import { requireUser } from "@/lib/auth/session";
import { assignSwim, DrawError, drawRemainingAtRandom, recordDrawn, resetDraw, resetWholeDraw, saveSwimNames, type SwimLake, undoLastDrawn } from "./service";

const DRAW_ROLES = ["admin", "staff", "bailiff"] as const;
const isDate = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d);

async function run(arrivalDate: string, fn: (by: string) => Promise<unknown>, ok: string): Promise<ActionState> {
  const user = await requireUser([...DRAW_ROLES]);
  if (!isDate(arrivalDate)) return { ok: false, message: "Unknown week." };
  try {
    await fn(user.name || user.email);
  } catch (e) {
    if (e instanceof DrawError) return { ok: false, message: e.message };
    console.error("[draw]", e);
    return { ok: false, message: "Something went wrong. Please try again." };
  }
  revalidatePath(`/weeks/${arrivalDate}/draw`);
  revalidatePath(`/weeks/${arrivalDate}`);
  return { ok: true, message: ok };
}

export async function recordDrawnAction(arrivalDate: string, passengerId: string) {
  return run(arrivalDate, (by) => recordDrawn(db(), arrivalDate, passengerId, by), "Recorded");
}
export async function drawRandomAction(arrivalDate: string) {
  return run(arrivalDate, (by) => drawRemainingAtRandom(db(), arrivalDate, by), "Drawn");
}
export async function undoDrawnAction(arrivalDate: string) {
  return run(arrivalDate, (by) => undoLastDrawn(db(), arrivalDate, by), "Undone");
}
export async function resetDrawAction(arrivalDate: string) {
  return run(arrivalDate, (by) => resetDraw(db(), arrivalDate, by), "Draw cleared");
}
export async function resetWholeDrawAction(arrivalDate: string) {
  return run(arrivalDate, (by) => resetWholeDraw(db(), arrivalDate, by), "Draw and all swims cleared");
}
export async function assignSwimAction(arrivalDate: string, passengerId: string, swimId: string | null) {
  return run(arrivalDate, (by) => assignSwim(db(), arrivalDate, passengerId, swimId, by), "Saved");
}

export async function saveSwimsAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  await requireUser(["admin"]);
  try {
    for (const lake of ["old", "long", "elf", "bay"] as SwimLake[]) {
      const names = String(fd.get(lake) ?? "").split(/\r?\n/);
      if (!names.some((n) => n.trim())) return { ok: false, message: "Each lake needs at least one swim." };
      await saveSwimNames(db(), lake, names);
    }
  } catch (e) {
    if (e instanceof DrawError) return { ok: false, message: e.message };
    throw e;
  }
  revalidatePath("/settings/swims");
  return { ok: true, message: "Swims saved." };
}
