/**
 * Les Quis capacity engine.
 *
 * Pure functions only — no database access — so every rule can be unit tested.
 * The rules implement §3 of Les-Quis-Project-Features-and-Requirements.md.
 *
 * Lakes:
 *  - Main draw pool (Old, Long, Elf): `drawPool` anglers (18).
 *  - Old + Long physically hold `oldLongSwims` anglers (13).
 *  - Elf holds `elfSwims` anglers (5). Individuals can book a guaranteed Elf swim ("elf",
 *    shared); Elf swims nobody has booked stay in the draw. Or one group books it exclusively.
 *  - Bay holds `bay` anglers (6) and can be booked exclusively by one group.
 * Non-anglers never use fishing capacity, so they are not part of this module.
 */

export type BookingType = "draw" | "bay" | "elf" | "elf_exclusive" | "bay_exclusive";

export const BOOKING_TYPES: readonly BookingType[] = [
  "draw",
  "bay",
  "elf",
  "elf_exclusive",
  "bay_exclusive",
] as const;

export interface CapacitySettings {
  /** Anglers in the Old/Long/Elf draw. */
  drawPool: number;
  /** Anglers Old + Long can physically hold (applies while Elf is exclusive). */
  oldLongSwims: number;
  /** Anglers Elf can hold — the maximum Elf exclusive group. */
  elfSwims: number;
  /** Minimum group size for an Elf exclusive (open question Q3). */
  elfExclusiveMin: number;
  /** Anglers Bay can hold for individual bookings. */
  bay: number;
  /** Minimum group size for a Bay exclusive (open question Q2). */
  bayExclusiveMin: number;
  /** Maximum group size for a Bay exclusive (open question Q2: 6 or 7). */
  bayExclusiveMax: number;
}

/** Values agreed on 2 October 2026. Stored per season in the database; these are the defaults. */
export const DEFAULT_CAPACITY: CapacitySettings = {
  drawPool: 18,
  oldLongSwims: 13,
  elfSwims: 5,
  elfExclusiveMin: 1,
  bay: 6,
  bayExclusiveMin: 6,
  bayExclusiveMax: 6,
};

/** One active booking's claim on a week. */
export interface Allocation {
  id?: string;
  type: BookingType;
  anglers: number;
}

export type ViolationCode =
  | "INVALID_ANGLERS"
  | "DRAW_FULL"
  | "OLD_LONG_FULL"
  | "ELF_EXCLUSIVE_TAKEN"
  | "ELF_EXCLUSIVE_TOO_LARGE"
  | "ELF_EXCLUSIVE_TOO_SMALL"
  | "ELF_FULL"
  | "ELF_HAS_INDIVIDUALS"
  | "BAY_FULL"
  | "BAY_EXCLUSIVE_TAKEN"
  | "BAY_HAS_INDIVIDUALS"
  | "BAY_EXCLUSIVE_TOO_LARGE"
  | "BAY_EXCLUSIVE_TOO_SMALL";

export interface Violation {
  code: ViolationCode;
  message: string;
}

export interface WeekTotals {
  drawAnglers: number;
  /** Individuals with a guaranteed (shared) Elf swim. */
  elfAnglers: number;
  elfExclusiveAnglers: number;
  elfExclusiveCount: number;
  bayAnglers: number;
  bayExclusiveAnglers: number;
  bayExclusiveCount: number;
  totalAnglers: number;
}

export function totals(allocations: readonly Allocation[]): WeekTotals {
  const t: WeekTotals = {
    drawAnglers: 0,
    elfAnglers: 0,
    elfExclusiveAnglers: 0,
    elfExclusiveCount: 0,
    bayAnglers: 0,
    bayExclusiveAnglers: 0,
    bayExclusiveCount: 0,
    totalAnglers: 0,
  };
  for (const a of allocations) {
    t.totalAnglers += a.anglers;
    switch (a.type) {
      case "draw":
        t.drawAnglers += a.anglers;
        break;
      case "elf":
        t.elfAnglers += a.anglers;
        break;
      case "elf_exclusive":
        t.elfExclusiveAnglers += a.anglers;
        t.elfExclusiveCount += 1;
        break;
      case "bay":
        t.bayAnglers += a.anglers;
        break;
      case "bay_exclusive":
        t.bayExclusiveAnglers += a.anglers;
        t.bayExclusiveCount += 1;
        break;
    }
  }
  return t;
}

/**
 * Validate a complete set of allocations for one week.
 * Returns every rule that is broken (empty array = valid).
 */
export function validateWeek(
  allocations: readonly Allocation[],
  s: CapacitySettings = DEFAULT_CAPACITY,
): Violation[] {
  const v: Violation[] = [];

  for (const a of allocations) {
    if (!Number.isInteger(a.anglers) || a.anglers < 1) {
      v.push({ code: "INVALID_ANGLERS", message: "Each booking needs at least one angler." });
      return v;
    }
    if (a.type === "elf_exclusive") {
      if (a.anglers > s.elfSwims)
        v.push({
          code: "ELF_EXCLUSIVE_TOO_LARGE",
          message: `An Elf exclusive group can have at most ${s.elfSwims} anglers.`,
        });
      if (a.anglers < s.elfExclusiveMin)
        v.push({
          code: "ELF_EXCLUSIVE_TOO_SMALL",
          message: `An Elf exclusive group needs at least ${s.elfExclusiveMin} anglers.`,
        });
    }
    if (a.type === "bay_exclusive") {
      if (a.anglers > s.bayExclusiveMax)
        v.push({
          code: "BAY_EXCLUSIVE_TOO_LARGE",
          message: `A Bay exclusive group can have at most ${s.bayExclusiveMax} anglers.`,
        });
      if (a.anglers < s.bayExclusiveMin)
        v.push({
          code: "BAY_EXCLUSIVE_TOO_SMALL",
          message: `A Bay exclusive group needs at least ${s.bayExclusiveMin} anglers.`,
        });
    }
  }

  const t = totals(allocations);

  // Elf exclusivity
  if (t.elfExclusiveCount > 1)
    v.push({ code: "ELF_EXCLUSIVE_TAKEN", message: "Elf is already booked exclusively this week." });

  // Draw pool (Old/Long/Elf)
  if (t.elfExclusiveCount > 0) {
    if (t.drawAnglers > s.oldLongSwims)
      v.push({
        code: "OLD_LONG_FULL",
        message: `While Elf is exclusive, Old and Long can only take ${s.oldLongSwims} draw anglers.`,
      });
  }
  if (t.drawAnglers + t.elfAnglers + t.elfExclusiveAnglers > s.drawPool)
    v.push({
      code: "DRAW_FULL",
      message: `Old, Long and Elf are limited to ${s.drawPool} anglers.`,
    });

  // Elf (shared): guaranteed swims; whatever's left stays in the draw.
  if (t.elfExclusiveCount > 0 && t.elfAnglers > 0)
    v.push({ code: "ELF_HAS_INDIVIDUALS", message: "Elf cannot be exclusive while individual anglers are booked on it." });
  if (t.elfAnglers > s.elfSwims) v.push({ code: "ELF_FULL", message: `Elf is limited to ${s.elfSwims} anglers.` });
  else if (t.elfAnglers > 0 && t.drawAnglers > s.oldLongSwims + s.elfSwims - t.elfAnglers)
    v.push({
      code: "OLD_LONG_FULL",
      message: `With ${t.elfAnglers} Elf swim${t.elfAnglers === 1 ? "" : "s"} booked, the draw can take ${s.oldLongSwims + s.elfSwims - t.elfAnglers} anglers.`,
    });

  // Bay
  if (t.bayExclusiveCount > 1)
    v.push({ code: "BAY_EXCLUSIVE_TAKEN", message: "Bay is already booked exclusively this week." });
  if (t.bayExclusiveCount > 0 && t.bayAnglers > 0)
    v.push({
      code: "BAY_HAS_INDIVIDUALS",
      message: "Bay cannot be exclusive while individual anglers are booked on it.",
    });
  if (t.bayAnglers > s.bay)
    v.push({ code: "BAY_FULL", message: `Bay is limited to ${s.bay} anglers.` });

  return v;
}

export interface FitResult {
  fits: boolean;
  violations: Violation[];
}

/**
 * Would `proposed` fit alongside the week's existing active allocations?
 * When editing a booking, pass its id as `replacingId` so its old allocation is ignored.
 */
export function checkFit(
  existing: readonly Allocation[],
  proposed: Allocation,
  s: CapacitySettings = DEFAULT_CAPACITY,
  replacingId?: string,
): FitResult {
  const others = replacingId ? existing.filter((a) => a.id !== replacingId) : existing;
  const violations = validateWeek([...others, proposed], s);
  return { fits: violations.length === 0, violations };
}

/**
 * Public widget answer: yes/no only. Deliberately returns a boolean so that
 * no capacity numbers can ever leak through the public API.
 */
export function isBookable(
  existing: readonly Allocation[],
  request: Allocation,
  s: CapacitySettings = DEFAULT_CAPACITY,
): boolean {
  return checkFit(existing, request, s).fits;
}

/** Staff-only summary of what remains for a week (never exposed publicly). */
export function remaining(allocations: readonly Allocation[], s: CapacitySettings = DEFAULT_CAPACITY) {
  const t = totals(allocations);
  const drawCap =
    t.elfExclusiveCount > 0
      ? Math.min(s.oldLongSwims, s.drawPool - t.elfExclusiveAnglers)
      : Math.min(s.drawPool - t.elfAnglers, s.oldLongSwims + s.elfSwims - t.elfAnglers);
  return {
    draw: Math.max(0, drawCap - t.drawAnglers),
    drawCapacity: drawCap,
    /** Shared Elf swims still bookable (they also come out of the draw). */
    elf: t.elfExclusiveCount > 0 ? 0 : Math.max(0, Math.min(s.elfSwims - t.elfAnglers, s.drawPool - t.drawAnglers - t.elfAnglers)),
    elfExclusiveAvailable: t.elfExclusiveCount === 0 && t.elfAnglers === 0 && t.drawAnglers <= s.oldLongSwims,
    bay: t.bayExclusiveCount > 0 ? 0 : Math.max(0, s.bay - t.bayAnglers),
    bayExclusiveAvailable: t.bayExclusiveCount === 0 && t.bayAnglers === 0,
    totals: t,
  };
}
