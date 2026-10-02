import { describe, expect, it } from "vitest";
import { calculateQuote } from "@/lib/pricing/quote";
import {
  type Allocation,
  checkFit,
  DEFAULT_CAPACITY,
  isBookable,
  remaining,
  validateWeek,
} from "./engine";

const draw = (anglers: number, id?: string): Allocation => ({ id, type: "draw", anglers });
const bay = (anglers: number, id?: string): Allocation => ({ id, type: "bay", anglers });
const elfEx = (anglers: number, id?: string): Allocation => ({ id, type: "elf_exclusive", anglers });
const bayEx = (anglers: number, id?: string): Allocation => ({ id, type: "bay_exclusive", anglers });

const codes = (a: Allocation[]) => validateWeek(a).map((v) => v.code);

describe("weekly totals", () => {
  it("an empty week is valid", () => {
    expect(validateWeek([])).toEqual([]);
  });

  it("a full week of 18 draw + 6 Bay = 24 anglers is valid", () => {
    expect(validateWeek([draw(10), draw(8), bay(6)])).toEqual([]);
  });

  it("counts every angler in a group, not the number of bookings", () => {
    // A 5-angler group uses five places.
    expect(remaining([draw(5)]).draw).toBe(13);
  });

  it("rejects zero or fractional angler counts", () => {
    expect(codes([draw(0)])).toContain("INVALID_ANGLERS");
    expect(codes([draw(1.5)])).toContain("INVALID_ANGLERS");
  });
});

describe("draw pool (Old, Long, Elf)", () => {
  it("allows exactly 18", () => {
    expect(isBookable([draw(12)], draw(6))).toBe(true);
  });

  it("rejects the 19th angler", () => {
    expect(checkFit([draw(18)], draw(1)).violations.map((v) => v.code)).toEqual(["DRAW_FULL"]);
  });

  it("a group that does not fit is refused even when some places remain", () => {
    expect(isBookable([draw(15)], draw(4))).toBe(false);
    expect(isBookable([draw(15)], draw(3))).toBe(true);
  });
});

describe("Elf exclusive", () => {
  it("allows one group of up to 5", () => {
    expect(isBookable([], elfEx(5))).toBe(true);
    expect(codes([elfEx(6)])).toContain("ELF_EXCLUSIVE_TOO_LARGE");
  });

  it("allows only one Elf exclusive per week", () => {
    expect(codes([elfEx(2), elfEx(2)])).toContain("ELF_EXCLUSIVE_TAKEN");
  });

  it("deducts only its actual anglers but caps the rest of the draw at 13 (worked example)", () => {
    // Group of 3 on Elf: Old/Long can still take only 13, so the main lakes hold 16 that week.
    const week = [elfEx(3)];
    expect(remaining(week).draw).toBe(13);
    expect(isBookable(week, draw(13))).toBe(true);
    expect(isBookable([elfEx(3), draw(13)], draw(1))).toBe(false);
  });

  it("is refused if more than 13 draw anglers are already booked", () => {
    expect(isBookable([draw(14)], elfEx(2))).toBe(false);
    expect(checkFit([draw(14)], elfEx(2)).violations.map((v) => v.code)).toContain("OLD_LONG_FULL");
    expect(isBookable([draw(13)], elfEx(5))).toBe(true);
  });

  it("a 5-angler Elf exclusive plus 13 draw is a full main pool", () => {
    expect(validateWeek([elfEx(5), draw(13)])).toEqual([]);
    expect(remaining([elfEx(5), draw(13)]).draw).toBe(0);
  });

  it("respects a configured minimum group size", () => {
    const s = { ...DEFAULT_CAPACITY, elfExclusiveMin: 4 };
    expect(isBookable([], elfEx(3), s)).toBe(false);
    expect(isBookable([], elfEx(4), s)).toBe(true);
  });
});

describe("Bay", () => {
  it("allows up to 6 individual anglers", () => {
    expect(isBookable([bay(4)], bay(2))).toBe(true);
    expect(isBookable([bay(4)], bay(3))).toBe(false);
  });

  it("Bay exclusive takes the whole lake", () => {
    expect(isBookable([bayEx(6)], bay(1))).toBe(false);
    expect(isBookable([bayEx(6)], bayEx(6))).toBe(false);
  });

  it("Bay exclusive is refused while individuals are booked on Bay", () => {
    expect(checkFit([bay(1)], bayEx(6)).violations.map((v) => v.code)).toContain("BAY_HAS_INDIVIDUALS");
  });

  it("Bay exclusive defaults to exactly 6 anglers (pending client question Q2)", () => {
    expect(isBookable([], bayEx(6))).toBe(true);
    expect(isBookable([], bayEx(5))).toBe(false);
    expect(isBookable([], bayEx(7))).toBe(false);
  });

  it("can be configured to allow 7 on a Bay exclusive if the client agrees", () => {
    const s = { ...DEFAULT_CAPACITY, bayExclusiveMax: 7 };
    expect(isBookable([], bayEx(7), s)).toBe(true);
  });

  it("Bay bookings never affect the draw pool", () => {
    expect(isBookable([bayEx(6)], draw(18))).toBe(true);
  });
});

describe("editing a booking", () => {
  it("ignores the booking's own current allocation", () => {
    const week = [draw(10, "a"), draw(8, "b")];
    // Growing booking b from 8 to 9 would exceed 18...
    expect(checkFit(week, draw(9, "b"), DEFAULT_CAPACITY, "b").fits).toBe(false);
    // ...but shrinking it, or keeping it the same size, is fine.
    expect(checkFit(week, draw(8, "b"), DEFAULT_CAPACITY, "b").fits).toBe(true);
    expect(checkFit(week, draw(6, "b"), DEFAULT_CAPACITY, "b").fits).toBe(true);
  });

  it("moving a group from the draw to an Elf exclusive is checked as a whole", () => {
    const week = [draw(13, "a"), draw(4, "b")];
    expect(checkFit(week, elfEx(4, "b"), DEFAULT_CAPACITY, "b").fits).toBe(true);
  });
});

describe("public yes/no answer", () => {
  it("returns only a boolean", () => {
    expect(typeof isBookable([], draw(2))).toBe("boolean");
  });
});

describe("Elf (shared): guaranteed swims, spare swims stay in the draw", () => {
  const S = DEFAULT_CAPACITY;
  it("takes up to 5 individual Elf anglers", () => {
    expect(isBookable([{ type: "elf", anglers: 3 }], { type: "elf", anglers: 2 }, S)).toBe(true);
    expect(isBookable([{ type: "elf", anglers: 3 }], { type: "elf", anglers: 3 }, S)).toBe(false);
  });

  it("spare Elf swims stay in the draw, so the main lakes still take 18", () => {
    const week = [{ type: "elf" as const, anglers: 2 }];
    expect(isBookable(week, { type: "draw", anglers: 16 }, S)).toBe(true);
    expect(isBookable(week, { type: "draw", anglers: 17 }, S)).toBe(false);
    expect(remaining(week, S)).toMatchObject({ draw: 16, drawCapacity: 16, elf: 3 });
  });

  it("Elf swims run out when the draw has filled the pool", () => {
    const week = [{ type: "draw" as const, anglers: 16 }];
    expect(isBookable(week, { type: "elf", anglers: 2 }, S)).toBe(true);
    expect(isBookable(week, { type: "elf", anglers: 3 }, S)).toBe(false);
    expect(remaining(week, S).elf).toBe(2);
  });

  it("can't mix with an Elf exclusive in the same week", () => {
    expect(isBookable([{ type: "elf", anglers: 1 }], { type: "elf_exclusive", anglers: 3 }, S)).toBe(false);
    expect(isBookable([{ type: "elf_exclusive", anglers: 3 }], { type: "elf", anglers: 1 }, S)).toBe(false);
    expect(remaining([{ type: "elf", anglers: 1 }], S).elfExclusiveAvailable).toBe(false);
  });

  it("is priced at the Elf (shared) price, or the Elf exclusive price if none is set", () => {
    const row = { seasonYear: 2027, packageType: "full_package" as const, anglerPence: 94_500, elfExclusiveAnglerPence: 99_500, nonAnglerPence: 29_500, foodPackagePence: null };
    expect(calculateQuote(row, { bookingType: "elf", anglers: 2, nonAnglers: 0 }).totalPence).toBe(199_000);
    expect(calculateQuote({ ...row, elfAnglerPence: 97_000 }, { bookingType: "elf", anglers: 2, nonAnglers: 0 }).totalPence).toBe(194_000);
  });
});
