/**
 * Arrival-day swim draw.
 *
 * Draw anglers (Old, Long & Elf) come out of the hat in order; the bailiff records that
 * order (or lets the app draw at random), then each angler picks a swim in turn from Old,
 * Long and any Elf swims not booked. Elf (shared or exclusive) anglers pick Elf swims and
 * Bay anglers pick Bay swims. One angler per swim per week (enforced by the database).
 */
import { and, asc, eq, inArray, isNotNull, sql } from "drizzle-orm";
import { type Database, schema } from "@/db";
import { effectiveStatus } from "@/lib/capacity/status";
import type { BookingType } from "@/lib/capacity/engine";

export class DrawError extends Error {}

import { allowedLakes, DEFAULT_SWIMS, type DrawGroup, groupOf, type SwimLake } from "./rules";

export { allowedLakes, DEFAULT_SWIMS, groupOf, LAKE_NAMES, type DrawGroup, type SwimLake } from "./rules";

export async function listSwims(db: Database, includeInactive = false) {
  let rows = await db.select().from(schema.swims).orderBy(asc(schema.swims.lake), asc(schema.swims.position));
  if (!rows.length) {
    await db.insert(schema.swims).values(
      (Object.keys(DEFAULT_SWIMS) as SwimLake[]).flatMap((lake) => DEFAULT_SWIMS[lake].map((name, i) => ({ lake, name, position: i }))),
    );
    rows = await db.select().from(schema.swims).orderBy(asc(schema.swims.lake), asc(schema.swims.position));
  }
  return includeInactive ? rows : rows.filter((s) => s.active);
}

/** Replace the swim list for a lake from "one name per line". Existing names keep their history. */
export async function saveSwimNames(db: Database, lake: SwimLake, names: string[]) {
  const clean = [...new Set(names.map((n) => n.trim().slice(0, 60)).filter(Boolean))];
  if (clean.length > 40) throw new DrawError("That's a lot of swims — 40 per lake at most.");
  const existing = (await listSwims(db, true)).filter((s) => s.lake === lake);
  for (const [i, name] of clean.entries()) {
    const match = existing.find((s) => s.name.toLowerCase() === name.toLowerCase());
    if (match) await db.update(schema.swims).set({ name, position: i, active: true }).where(eq(schema.swims.id, match.id));
    else await db.insert(schema.swims).values({ lake, name, position: i });
  }
  const keep = new Set(clean.map((n) => n.toLowerCase()));
  for (const s of existing) if (!keep.has(s.name.toLowerCase()) && s.active) await db.update(schema.swims).set({ active: false }).where(eq(schema.swims.id, s.id));
}

export interface DrawAngler {
  passengerId: string;
  name: string;
  bookingId: string;
  reference: string;
  bookingType: BookingType;
  group: DrawGroup;
  drawPosition: number | null;
  swimId: string | null;
}

export async function loadDraw(db: Database, arrivalDate: string, now: Date = new Date()) {
  const bookings = await db.select().from(schema.bookings).where(eq(schema.bookings.arrivalDate, arrivalDate));
  const active = bookings.filter((b) => !["cancelled", "expired"].includes(effectiveStatus(b, now)));
  const byId = new Map(active.map((b) => [b.id, b]));
  const passengers = active.length
    ? await db
        .select({ passenger: schema.passengers, assignment: schema.swimAssignments })
        .from(schema.passengers)
        .leftJoin(schema.swimAssignments, eq(schema.swimAssignments.passengerId, schema.passengers.id))
        .where(and(inArray(schema.passengers.bookingId, [...byId.keys()]), eq(schema.passengers.role, "angler")))
        .orderBy(asc(schema.passengers.bookingId), asc(schema.passengers.position))
    : [];
  const swims = await listSwims(db);

  const anglers: DrawAngler[] = passengers.map(({ passenger: p, assignment: a }) => {
    const b = byId.get(p.bookingId)!;
    return {
      passengerId: p.id,
      name: p.fullName ?? `Name TBC (${b.reference})`,
      bookingId: b.id,
      reference: b.reference,
      bookingType: b.bookingType,
      group: groupOf(b.bookingType),
      drawPosition: a?.drawPosition ?? null,
      swimId: a?.swimId ?? null,
    };
  });

  const takenBy = new Map(anglers.filter((a) => a.swimId).map((a) => [a.swimId!, a]));
  const elfSwims = swims.filter((s) => s.lake === "elf");
  const ctx = {
    elfExclusive: active.some((b) => b.bookingType === "elf_exclusive"),
    freeElf: elfSwims.filter((s) => !takenBy.has(s.id)).length,
    elfWaiting: anglers.filter((a) => a.group === "elf" && !a.swimId).length,
  };
  const draw = anglers.filter((a) => a.group === "draw");
  const ordered = draw.filter((a) => a.drawPosition !== null).sort((x, y) => x.drawPosition! - y.drawPosition!);
  return {
    arrivalDate,
    swims,
    takenBy,
    ctx,
    ordered,
    unordered: draw.filter((a) => a.drawPosition === null),
    nextToPick: ordered.find((a) => !a.swimId) ?? null,
    elf: anglers.filter((a) => a.group === "elf"),
    bay: anglers.filter((a) => a.group === "bay"),
    all: anglers,
  };
}

async function anglerOnWeek(db: Database, arrivalDate: string, passengerId: string) {
  const data = await loadDraw(db, arrivalDate);
  const angler = data.all.find((a) => a.passengerId === passengerId);
  if (!angler) throw new DrawError("That angler isn't on an active booking this week.");
  return { data, angler };
}

async function upsert(db: Database, arrivalDate: string, passengerId: string, set: { drawPosition?: number | null; swimId?: string | null }, by: string) {
  await db
    .insert(schema.swimAssignments)
    .values({ passengerId, arrivalDate, ...set, updatedBy: by })
    .onConflictDoUpdate({ target: schema.swimAssignments.passengerId, set: { ...set, updatedBy: by } });
}

async function nextPosition(db: Database, arrivalDate: string) {
  const [{ max }] = await db
    .select({ max: sql<number>`coalesce(max(${schema.swimAssignments.drawPosition}), 0)::int` })
    .from(schema.swimAssignments)
    .where(eq(schema.swimAssignments.arrivalDate, arrivalDate));
  return max + 1;
}

/** Tap a name as it comes out of the hat: it gets the next number. */
export async function recordDrawn(db: Database, arrivalDate: string, passengerId: string, by: string) {
  const { angler } = await anglerOnWeek(db, arrivalDate, passengerId);
  if (angler.group !== "draw") throw new DrawError("Only draw anglers go in the hat.");
  if (angler.drawPosition !== null) return angler.drawPosition;
  const position = await nextPosition(db, arrivalDate);
  await upsert(db, arrivalDate, passengerId, { drawPosition: position }, by);
  return position;
}

/** Let the app draw the remaining names at random. */
export async function drawRemainingAtRandom(db: Database, arrivalDate: string, by: string, random: () => number = Math.random) {
  const { unordered } = await loadDraw(db, arrivalDate);
  const shuffled = [...unordered];
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  let position = await nextPosition(db, arrivalDate);
  for (const a of shuffled) await upsert(db, arrivalDate, a.passengerId, { drawPosition: position++ }, by);
  return shuffled.length;
}

/** Undo the last name drawn (only if they haven't picked a swim yet). */
export async function undoLastDrawn(db: Database, arrivalDate: string, by: string) {
  const { ordered } = await loadDraw(db, arrivalDate);
  const last = ordered.at(-1);
  if (!last) return null;
  if (last.swimId) throw new DrawError(`${last.name} has already picked a swim. Clear their swim first.`);
  await upsert(db, arrivalDate, last.passengerId, { drawPosition: null }, by);
  return last.passengerId;
}

/** Start the draw again: clears the order and the swims picked by draw anglers. */
export async function resetDraw(db: Database, arrivalDate: string, by: string) {
  const { ordered } = await loadDraw(db, arrivalDate);
  for (const a of ordered) await upsert(db, arrivalDate, a.passengerId, { drawPosition: null, swimId: null }, by);
  await db.insert(schema.activity).values({ action: "draw.reset", details: { arrivalDate }, actorLabel: by });
}

/** Clear the whole week: draw order and every swim picked (draw, Elf and Bay). */
export async function resetWholeDraw(db: Database, arrivalDate: string, by: string) {
  await db
    .update(schema.swimAssignments)
    .set({ drawPosition: null, swimId: null, updatedBy: by })
    .where(eq(schema.swimAssignments.arrivalDate, arrivalDate));
  await db.insert(schema.activity).values({ action: "draw.reset", details: { arrivalDate, all: true }, actorLabel: by });
}

/** Record (or clear, with swimId null) an angler's swim. */
export async function assignSwim(db: Database, arrivalDate: string, passengerId: string, swimId: string | null, by: string) {
  const { data, angler } = await anglerOnWeek(db, arrivalDate, passengerId);
  if (swimId) {
    const swim = data.swims.find((s) => s.id === swimId);
    if (!swim) throw new DrawError("That swim isn't in the list.");
    const holder = data.takenBy.get(swimId);
    if (holder && holder.passengerId !== passengerId) throw new DrawError(`${swim.name} is already taken by ${holder.name}.`);
    const ctx = angler.group === "elf" ? data.ctx : { ...data.ctx, freeElf: data.ctx.freeElf + (angler.swimId && data.swims.find((s) => s.id === angler.swimId)?.lake === "elf" ? 1 : 0) };
    if (!allowedLakes(angler.group, ctx).includes(swim.lake as SwimLake))
      throw new DrawError(
        swim.lake === "elf"
          ? "Elf swims are kept for the anglers who booked Elf until they've picked."
          : `${angler.name} is booked on ${angler.group === "bay" ? "Bay" : angler.group === "elf" ? "Elf" : "the draw"}, so can't take ${swim.name}.`,
      );
    if (angler.group === "draw" && angler.drawPosition === null) throw new DrawError("Record their place in the draw first.");
  }
  try {
    await upsert(db, arrivalDate, passengerId, { swimId }, by);
  } catch (e) {
    if (String((e as Error).message).includes("swim_assignments_swim_unique") || (e as { code?: string }).code === "23505")
      throw new DrawError("Someone has just taken that swim. Pick another.");
    throw e;
  }
  const swimName = swimId ? data.swims.find((s) => s.id === swimId)?.name : null;
  await db.insert(schema.activity).values({
    action: "draw.swim_assigned",
    bookingId: angler.bookingId,
    details: { angler: angler.name, swim: swimName ?? null },
    actorLabel: by,
  });
}

/** Swim and draw number per passenger, for manifests. */
export async function swimsForWeek(db: Database, arrivalDate: string) {
  const rows = await db
    .select({ passengerId: schema.swimAssignments.passengerId, drawPosition: schema.swimAssignments.drawPosition, swim: schema.swims.name })
    .from(schema.swimAssignments)
    .leftJoin(schema.swims, eq(schema.swimAssignments.swimId, schema.swims.id))
    .where(and(eq(schema.swimAssignments.arrivalDate, arrivalDate), isNotNull(schema.swimAssignments.passengerId)));
  return new Map(rows.map((r) => [r.passengerId, { drawPosition: r.drawPosition, swim: r.swim }]));
}
