/** Enquiry operations: create, ownership, status and notes. */
import { and, eq, isNull } from "drizzle-orm";
import { type Database, schema } from "@/db";
import type { Actor } from "@/lib/bookings/service";
import type { EnquiryStatus } from "@/lib/format";

export class EnquiryError extends Error {}

export interface NewEnquiryInput {
  source: "website" | "phone" | "email" | "staff" | "returning";
  firstName: string;
  lastName: string;
  email: string;
  phone?: string | null;
  arrivalDate?: string | null;
  lakePreference: "draw" | "bay" | "elf" | "elf_exclusive" | "bay_exclusive" | "no_preference";
  anglers: number;
  nonAnglers: number;
  message?: string | null;
  shownBookable?: boolean | null;
  waitlistRequested?: boolean;
  idempotencyKey?: string | null;
  /** Where a website visitor came from (Facebook ad, UTM tags…). */
  attribution?: Record<string, string> | null;
}

export async function createEnquiry(db: Database, input: NewEnquiryInput, actor: Actor, assignTo?: string | null) {
  if (input.anglers < 1) throw new EnquiryError("At least one angler is needed.");
  let packageType: "full_package" | "self_drive" | null = null;
  if (input.arrivalDate) {
    const [week] = await db.select().from(schema.tripWeeks).where(eq(schema.tripWeeks.arrivalDate, input.arrivalDate));
    packageType = week?.packageType ?? null;
  }
  const inserted = await db
    .insert(schema.enquiries)
    .values({
      source: input.source,
      firstName: input.firstName.trim(),
      lastName: input.lastName.trim(),
      email: input.email.trim().toLowerCase(),
      phone: input.phone?.trim() || null,
      arrivalDate: input.arrivalDate || null,
      lakePreference: input.lakePreference,
      packageType,
      anglers: input.anglers,
      nonAnglers: input.nonAnglers,
      message: input.message?.trim() || null,
      shownBookable: input.shownBookable ?? null,
      waitlistRequested: input.waitlistRequested ?? false,
      status: input.waitlistRequested ? "waitlist" : "new",
      assignedToUserId: assignTo ?? null,
      idempotencyKey: input.idempotencyKey ?? null,
      attribution: input.attribution ?? null,
    })
    .onConflictDoNothing({ target: schema.enquiries.idempotencyKey })
    .returning({ id: schema.enquiries.id });

  if (!inserted[0]) {
    // Same submission retried — return the original.
    const [orig] = await db
      .select({ id: schema.enquiries.id })
      .from(schema.enquiries)
      .where(eq(schema.enquiries.idempotencyKey, input.idempotencyKey!));
    return { id: orig.id, duplicate: true };
  }
  await db.insert(schema.activity).values({
    action: "enquiry.created",
    enquiryId: inserted[0].id,
    details: { source: input.source },
    actorUserId: actor.id,
    actorLabel: actor.label,
  });
  return { id: inserted[0].id, duplicate: false };
}

/** Claim an unassigned enquiry. Fails if someone else claimed it first. */
export async function claimEnquiry(db: Database, enquiryId: string, actor: Actor & { id: string }) {
  const rows = await db
    .update(schema.enquiries)
    .set({ assignedToUserId: actor.id })
    .where(and(eq(schema.enquiries.id, enquiryId), isNull(schema.enquiries.assignedToUserId)))
    .returning({ id: schema.enquiries.id });
  if (!rows[0]) throw new EnquiryError("Someone else has already picked this enquiry up.");
  await db.insert(schema.activity).values({ action: "enquiry.claimed", enquiryId, actorUserId: actor.id, actorLabel: actor.label });
}

/** Release an enquiry. The owner can release it; admins can release anyone's. */
export async function releaseEnquiry(db: Database, enquiryId: string, actor: Actor & { id: string }, isAdmin: boolean) {
  const where = isAdmin
    ? eq(schema.enquiries.id, enquiryId)
    : and(eq(schema.enquiries.id, enquiryId), eq(schema.enquiries.assignedToUserId, actor.id));
  const rows = await db.update(schema.enquiries).set({ assignedToUserId: null }).where(where).returning({ id: schema.enquiries.id });
  if (!rows[0]) throw new EnquiryError("Only the person handling this enquiry (or an admin) can release it.");
  await db.insert(schema.activity).values({ action: "enquiry.released", enquiryId, actorUserId: actor.id, actorLabel: actor.label });
}

export async function updateEnquiryStatus(
  db: Database,
  enquiryId: string,
  status: Exclude<EnquiryStatus, "converted">,
  followUpOn: string | null,
  actor: Actor,
) {
  const [current] = await db.select().from(schema.enquiries).where(eq(schema.enquiries.id, enquiryId));
  if (!current) throw new EnquiryError("Enquiry not found.");
  if (current.status === "converted") throw new EnquiryError("This enquiry has been converted to a booking.");
  await db.update(schema.enquiries).set({ status, followUpOn }).where(eq(schema.enquiries.id, enquiryId));
  await db.insert(schema.activity).values({
    action: "enquiry.status_changed",
    enquiryId,
    details: { from: current.status, to: status, followUpOn },
    actorUserId: actor.id,
    actorLabel: actor.label,
  });
}

export async function addEnquiryNote(db: Database, enquiryId: string, note: string, actor: Actor) {
  if (!note.trim()) throw new EnquiryError("The note is empty.");
  await db.insert(schema.activity).values({ action: "note", enquiryId, note: note.trim(), actorUserId: actor.id, actorLabel: actor.label });
}

export interface EnquiryEdit {
  firstName: string;
  lastName: string;
  email: string;
  phone?: string | null;
  arrivalDate?: string | null;
  lakePreference: NewEnquiryInput["lakePreference"];
  anglers: number;
  nonAnglers: number;
}

/** Staff correct an enquiry's details (e.g. the customer rings to add two more anglers). */
export async function updateEnquiry(db: Database, enquiryId: string, input: EnquiryEdit, actor: Actor) {
  if (input.anglers < 1) throw new EnquiryError("At least one angler is needed.");
  const [current] = await db.select().from(schema.enquiries).where(eq(schema.enquiries.id, enquiryId));
  if (!current) throw new EnquiryError("Enquiry not found.");
  if (current.status === "converted") throw new EnquiryError("This enquiry has become a booking. Change the booking instead.");
  let packageType = current.packageType;
  const arrivalDate = input.arrivalDate || null;
  if (arrivalDate !== current.arrivalDate) {
    const [week] = arrivalDate
      ? await db.select().from(schema.tripWeeks).where(eq(schema.tripWeeks.arrivalDate, arrivalDate))
      : [];
    packageType = week?.packageType ?? null;
  }
  const next = {
    firstName: input.firstName.trim(),
    lastName: input.lastName.trim(),
    email: input.email.trim().toLowerCase(),
    phone: input.phone?.trim() || null,
    arrivalDate,
    lakePreference: input.lakePreference,
    anglers: input.anglers,
    nonAnglers: input.nonAnglers,
  };
  const changes: Record<string, { from: unknown; to: unknown }> = {};
  for (const [k, v] of Object.entries(next)) {
    const before = current[k as keyof typeof next];
    if (before !== v) changes[k] = { from: before, to: v };
  }
  if (!Object.keys(changes).length) return { changed: 0 };
  // Keep any names already taken down in step with the new counts.
  const saved = current.partyNames as PartyNames | null;
  const fit = (list: Array<string | null>, n: number) => [...list.slice(0, n), ...Array(Math.max(0, n - list.length)).fill(null)];
  const partyNames = saved
    ? { anglers: fit(saved.anglers ?? [], next.anglers), nonAnglers: fit(saved.nonAnglers ?? [], next.nonAnglers) }
    : null;
  await db.update(schema.enquiries).set({ ...next, packageType, partyNames }).where(eq(schema.enquiries.id, enquiryId));
  await db.insert(schema.activity).values({
    action: "enquiry.updated",
    enquiryId,
    details: { changes },
    actorUserId: actor.id,
    actorLabel: actor.label,
  });
  return { changed: Object.keys(changes).length };
}

export interface PartyNames {
  anglers: Array<string | null>;
  nonAnglers: Array<string | null>;
}

const cleanNames = (list: Array<string | null | undefined>) => list.map((n) => (n ?? "").trim().slice(0, 120) || null);

/**
 * Save the party taken down on an enquiry (before a booking exists). The angler and
 * non-angler counts follow the list, so the availability check stays right.
 */
export async function saveEnquiryParty(db: Database, enquiryId: string, party: PartyNames, actor: Actor) {
  const anglers = cleanNames(party.anglers);
  const nonAnglers = cleanNames(party.nonAnglers);
  if (anglers.length < 1) throw new EnquiryError("At least one angler is needed.");
  if (anglers.length > 30 || nonAnglers.length > 20) throw new EnquiryError("That's more people than one booking can take.");
  const [current] = await db.select().from(schema.enquiries).where(eq(schema.enquiries.id, enquiryId));
  if (!current) throw new EnquiryError("Enquiry not found.");
  if (current.status === "converted") throw new EnquiryError("This enquiry has become a booking. Change the names on the booking instead.");
  await db
    .update(schema.enquiries)
    .set({ partyNames: { anglers, nonAnglers }, anglers: anglers.length, nonAnglers: nonAnglers.length })
    .where(eq(schema.enquiries.id, enquiryId));
  const changes: Record<string, { from: unknown; to: unknown }> = {};
  if (current.anglers !== anglers.length) changes.anglers = { from: current.anglers, to: anglers.length };
  if (current.nonAnglers !== nonAnglers.length) changes.nonAnglers = { from: current.nonAnglers, to: nonAnglers.length };
  if (Object.keys(changes).length)
    await db.insert(schema.activity).values({ action: "enquiry.updated", enquiryId, details: { changes }, actorUserId: actor.id, actorLabel: actor.label });
  return { anglers: anglers.length, nonAnglers: nonAnglers.length, countsChanged: Object.keys(changes).length > 0 };
}

/** The party to show on an enquiry: saved names, or the lead plus TBCs for the counts. */
export function enquiryParty(e: { firstName: string; lastName: string; anglers: number; nonAnglers: number; partyNames: unknown }): PartyNames {
  const saved = e.partyNames as PartyNames | null;
  if (saved?.anglers?.length) return { anglers: saved.anglers, nonAnglers: saved.nonAnglers ?? [] };
  return {
    anglers: [`${e.firstName} ${e.lastName}`, ...Array(Math.max(0, e.anglers - 1)).fill(null)],
    nonAnglers: Array(e.nonAnglers).fill(null),
  };
}
