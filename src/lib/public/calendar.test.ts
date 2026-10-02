import { describe, expect, it } from "vitest";
import { DEFAULT_CAPACITY } from "@/lib/capacity/engine";
import { buildPublicCalendar, type PublicSeasonInput } from "./calendar";

const season: PublicSeasonInput = {
  year: 2027,
  publicBookingOpen: true,
  capacity: DEFAULT_CAPACITY,
  deposit: { perAnglerPence: 25_000, perNonAnglerPence: 0 },
  prices: [
    { seasonYear: 2027, packageType: "full_package", anglerPence: 94_500, elfExclusiveAnglerPence: 99_500, nonAnglerPence: 29_500, foodPackagePence: null },
    { seasonYear: 2027, packageType: "self_drive", anglerPence: 46_000, elfExclusiveAnglerPence: 49_500, nonAnglerPence: 20_000, foodPackagePence: 23_500 },
  ],
};

const weeks = [
  { arrivalDate: "2027-05-08", packageType: "full_package" as const, open: true, seasonYear: 2027 },
  { arrivalDate: "2027-05-15", packageType: "full_package" as const, open: true, seasonYear: 2027 },
  { arrivalDate: "2027-05-22", packageType: "full_package" as const, open: false, seasonYear: 2027 },
  { arrivalDate: "2027-06-05", packageType: "self_drive" as const, open: true, seasonYear: 2027 },
];

const allocations = new Map([["2027-05-15", [{ type: "draw" as const, anglers: 15 }]]]);

const build = (request: { anglers: number; nonAnglers: number; lake: "draw" | "bay" | "elf_exclusive" | "bay_exclusive" }, today = "2027-01-01") =>
  buildPublicCalendar({ request, weeks, seasons: [season], allocations, today });

describe("public calendar", () => {
  it("marks each week bookable or not for the whole party", () => {
    const cal = build({ anglers: 4, nonAnglers: 0, lake: "draw" });
    expect(cal.weeks.map((w) => [w.date, w.bookable])).toEqual([
      ["2027-05-08", true],
      ["2027-05-15", false], // only 3 draw places left — not enough for 4
      ["2027-05-22", false], // closed
      ["2027-06-05", true],
    ]);
  });

  it("a smaller party can still book a nearly full week", () => {
    expect(build({ anglers: 3, nonAnglers: 0, lake: "draw" }).weeks[1].bookable).toBe(true);
  });

  it("never exposes capacity numbers — only date, package and a yes/no", () => {
    const cal = build({ anglers: 2, nonAnglers: 0, lake: "draw" });
    for (const w of cal.weeks) expect(Object.keys(w).sort()).toEqual(["bookable", "date", "packageType"]);
    expect(JSON.stringify(cal)).not.toMatch(/remaining|left|capacity|anglers/i);
  });

  it("hides past weeks and seasons not yet open on the website", () => {
    expect(build({ anglers: 2, nonAnglers: 0, lake: "draw" }, "2027-05-15").weeks.map((w) => w.date)).toEqual([
      "2027-05-22",
      "2027-06-05",
    ]);
    const closedSeason = buildPublicCalendar({
      request: { anglers: 2, nonAnglers: 0, lake: "draw" },
      weeks,
      seasons: [{ ...season, publicBookingOpen: false }],
      allocations,
      today: "2027-01-01",
    });
    expect(closedSeason.weeks).toEqual([]);
  });

  it("explains when a party can never suit the chosen lake option", () => {
    const bayEx = build({ anglers: 4, nonAnglers: 0, lake: "bay_exclusive" });
    expect(bayEx.partyValid).toBe(false);
    expect(bayEx.partyMessage).toMatch(/group of 6/);
    expect(build({ anglers: 7, nonAnglers: 0, lake: "bay" }).partyMessage).toMatch(/up to 6/);
    expect(build({ anglers: 6, nonAnglers: 0, lake: "elf_exclusive" }).partyMessage).toMatch(/up to 5/);
  });

  it("estimates price and deposit for the party per package", () => {
    const cal = build({ anglers: 4, nonAnglers: 1, lake: "elf_exclusive" });
    expect(cal.estimates["2027:full_package"]).toEqual({ totalPence: 4 * 99_500 + 29_500, depositPence: 100_000, foodPackagePence: null });
    expect(cal.estimates["2027:self_drive"].foodPackagePence).toBe(23_500);
  });
});
