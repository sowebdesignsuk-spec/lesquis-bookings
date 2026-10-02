import { describe, expect, it } from "vitest";
import { calculateQuote, formatPence, type PriceRow } from "./quote";
import {
  balanceDueDate,
  defaultPackageFor,
  departureDate,
  isInsideBalanceWindow,
  isSaturday,
  saturdaysBetween,
} from "./season";

// 2027 prices from lesquis.com (non-angler/food values are 2026 placeholders pending Q5).
const fullPackage2027: PriceRow = {
  seasonYear: 2027,
  packageType: "full_package",
  anglerPence: 94_500,
  elfExclusiveAnglerPence: 99_500,
  nonAnglerPence: 29_500,
  foodPackagePence: null,
};
const selfDrive2027: PriceRow = {
  seasonYear: 2027,
  packageType: "self_drive",
  anglerPence: 46_000,
  elfExclusiveAnglerPence: 49_500,
  nonAnglerPence: 20_000,
  foodPackagePence: 23_500,
};

describe("weeks", () => {
  it("recognises Saturdays", () => {
    expect(isSaturday("2027-04-03")).toBe(true);
    expect(isSaturday("2027-04-04")).toBe(false);
  });

  it("every trip ends the following Saturday", () => {
    expect(departureDate("2027-04-03")).toBe("2027-04-10");
  });

  it("lists Saturdays across a season", () => {
    expect(saturdaysBetween("2027-04-03", "2027-04-24")).toEqual([
      "2027-04-03",
      "2027-04-10",
      "2027-04-17",
      "2027-04-24",
    ]);
  });

  it("rejects impossible dates", () => {
    expect(() => isSaturday("2027-02-30")).toThrow();
  });
});

describe("package by month", () => {
  it("coach months are April, May, August, September", () => {
    for (const d of ["2027-04-03", "2027-05-01", "2027-08-07", "2027-09-04"])
      expect(defaultPackageFor(d)).toBe("full_package");
  });
  it("self drive months are June, July, October", () => {
    for (const d of ["2027-06-05", "2027-07-03", "2027-10-02"]) expect(defaultPackageFor(d)).toBe("self_drive");
  });
  it("winter has no default package", () => {
    expect(defaultPackageFor("2027-01-02")).toBeNull();
  });
});

describe("balance due", () => {
  it("is 8 weeks before arrival", () => {
    expect(balanceDueDate("2027-06-05")).toBe("2027-04-10");
  });
  it("detects late bookings inside the balance window", () => {
    expect(isInsideBalanceWindow("2027-06-05", "2027-04-10")).toBe(true);
    expect(isInsideBalanceWindow("2027-06-05", "2027-04-09")).toBe(false);
  });
});

describe("quotes", () => {
  it("prices a 5-angler draw group on the full package", () => {
    const q = calculateQuote(fullPackage2027, { bookingType: "draw", anglers: 5, nonAnglers: 0 });
    expect(q.totalPence).toBe(472_500);
    expect(q.depositPence).toBe(125_000);
  });

  it("uses the Elf rate only for Elf exclusives", () => {
    expect(calculateQuote(fullPackage2027, { bookingType: "elf_exclusive", anglers: 4, nonAnglers: 0 }).totalPence).toBe(
      398_000,
    );
    expect(calculateQuote(fullPackage2027, { bookingType: "draw", anglers: 4, nonAnglers: 0 }).totalPence).toBe(378_000);
  });

  it("adds non-anglers and optional food packages", () => {
    const q = calculateQuote(selfDrive2027, {
      bookingType: "bay",
      anglers: 2,
      nonAnglers: 1,
      foodPackages: 3,
    });
    expect(q.lines.map((l) => l.label)).toEqual(["Angler", "Non-angler", "Food package"]);
    expect(q.totalPence).toBe(2 * 46_000 + 20_000 + 3 * 23_500);
  });

  it("applies staff adjustments and never asks for a deposit above the total", () => {
    const q = calculateQuote(selfDrive2027, { bookingType: "draw", anglers: 1, nonAnglers: 0, adjustmentPence: -30_000 });
    expect(q.totalPence).toBe(16_000);
    expect(q.depositPence).toBe(16_000);
  });

  it("formats pounds", () => {
    expect(formatPence(94_500)).toBe("£945.00");
  });
});

describe("default season", () => {
  it("shows the current year, else the next one, else the latest", async () => {
    const { defaultSeasonYear } = await import("./season");
    expect(defaultSeasonYear([2027, 2026], 2026)).toBe(2026);
    expect(defaultSeasonYear([2028, 2027], 2026)).toBe(2027);
    expect(defaultSeasonYear([2025, 2024], 2026)).toBe(2025);
    expect(defaultSeasonYear([], 2026)).toBeUndefined();
  });
});
