"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { db } from "@/db";
import type { ActionState } from "@/lib/action-state";
import { requireUser } from "@/lib/auth/session";
import {
  addEnquiryNote,
  claimEnquiry,
  createEnquiry,
  EnquiryError,
  releaseEnquiry,
  saveEnquiryParty,
  updateEnquiry,
  updateEnquiryStatus,
} from "./service";

const STAFF = ["admin", "staff"] as const;

function fail(e: unknown): ActionState {
  if (e instanceof EnquiryError) return { ok: false, message: e.message };
  console.error(e);
  return { ok: false, message: "Something went wrong. Please try again." };
}

const newSchema = z.object({
  source: z.enum(["phone", "email", "staff"]),
  firstName: z.string().trim().min(1, "Enter a first name."),
  lastName: z.string().trim().min(1, "Enter a last name."),
  email: z.email("Enter a valid email address."),
  phone: z.string().trim().optional(),
  arrivalDate: z.string().optional(),
  lakePreference: z.enum(["draw", "bay", "elf", "elf_exclusive", "bay_exclusive", "no_preference"]),
  anglers: z.coerce.number().int().min(1, "At least one angler.").max(30),
  nonAnglers: z.coerce.number().int().min(0).max(20),
  message: z.string().max(4000).optional(),
  assignToMe: z.string().optional(),
});

export async function createEnquiryAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireUser([...STAFF]);
  const parsed = newSchema.safeParse(Object.fromEntries(fd));
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message };
  const v = parsed.data;
  let id: string;
  try {
    ({ id } = await createEnquiry(
      db(),
      { ...v, arrivalDate: v.arrivalDate || null },
      { id: user.id, label: user.email },
      v.assignToMe === "on" ? user.id : null,
    ));
  } catch (e) {
    return fail(e);
  }
  redirect(`/enquiries/${id}`);
}

export async function claimEnquiryAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireUser([...STAFF]);
  const id = String(fd.get("enquiryId"));
  try {
    await claimEnquiry(db(), id, { id: user.id, label: user.email });
  } catch (e) {
    return fail(e);
  }
  revalidatePath(`/enquiries/${id}`);
  return { ok: true, message: "It's yours." };
}

export async function releaseEnquiryAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireUser([...STAFF]);
  const id = String(fd.get("enquiryId"));
  try {
    await releaseEnquiry(db(), id, { id: user.id, label: user.email }, user.role === "admin");
  } catch (e) {
    return fail(e);
  }
  revalidatePath(`/enquiries/${id}`);
  return { ok: true, message: "Released." };
}

export async function updateEnquiryStatusAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireUser([...STAFF]);
  const parsed = z
    .object({
      enquiryId: z.uuid(),
      status: z.enum(["new", "contacted", "waiting_for_customer", "waitlist", "closed"]),
      followUpOn: z.string().optional(),
    })
    .safeParse(Object.fromEntries(fd));
  if (!parsed.success) return { ok: false, message: "Check the status." };
  try {
    await updateEnquiryStatus(db(), parsed.data.enquiryId, parsed.data.status, parsed.data.followUpOn || null, {
      id: user.id,
      label: user.email,
    });
  } catch (e) {
    return fail(e);
  }
  revalidatePath(`/enquiries/${parsed.data.enquiryId}`);
  return { ok: true, message: "Saved." };
}

export async function addEnquiryNoteAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireUser([...STAFF]);
  const id = String(fd.get("enquiryId"));
  try {
    await addEnquiryNote(db(), id, String(fd.get("note") ?? ""), { id: user.id, label: user.email });
  } catch (e) {
    return fail(e);
  }
  revalidatePath(`/enquiries/${id}`);
  return { ok: true, message: "Note added." };
}

const editSchema = newSchema.omit({ source: true, message: true, assignToMe: true }).extend({ enquiryId: z.uuid() });

export async function updateEnquiryAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireUser([...STAFF]);
  const parsed = editSchema.safeParse(Object.fromEntries(fd));
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message };
  const { enquiryId, ...v } = parsed.data;
  try {
    const r = await updateEnquiry(db(), enquiryId, { ...v, arrivalDate: v.arrivalDate || null }, { id: user.id, label: user.email });
    revalidatePath(`/enquiries/${enquiryId}`);
    revalidatePath("/enquiries");
    return { ok: true, message: r.changed ? "Saved. Availability below is updated." : "No changes to save." };
  } catch (e) {
    return fail(e);
  }
}

/** Called from the party list on an enquiry (not a form submit): saves names as staff go. */
export async function saveEnquiryPartyAction(
  enquiryId: string,
  anglers: Array<string | null>,
  nonAnglers: Array<string | null>,
): Promise<ActionState> {
  const user = await requireUser([...STAFF]);
  if (!z.uuid().safeParse(enquiryId).success) return { ok: false, message: "Enquiry not found." };
  try {
    const r = await saveEnquiryParty(db(), enquiryId, { anglers, nonAnglers }, { id: user.id, label: user.email });
    if (r.countsChanged) revalidatePath(`/enquiries/${enquiryId}`);
    return { ok: true, message: "Saved" };
  } catch (e) {
    return fail(e);
  }
}
