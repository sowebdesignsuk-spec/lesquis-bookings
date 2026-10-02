import { defaultPackageFor, isSaturday, type PackageType, saturdaysBetween } from "@/lib/pricing/season";

export interface WeekSeed {
  arrivalDate: string;
  packageType: PackageType;
  open: boolean;
  notes: string | null;
}

/**
 * Build the trip weeks for a new season.
 * Weeks in months with a standard package (April–October) are open with that package.
 * Any other month is created closed with a note, so staff choose deliberately.
 */
export function buildSeasonWeeks(firstSaturday: string, lastSaturday: string): WeekSeed[] {
  if (!isSaturday(firstSaturday)) throw new Error("The first arrival date must be a Saturday.");
  if (!isSaturday(lastSaturday)) throw new Error("The last arrival date must be a Saturday.");
  if (lastSaturday < firstSaturday) throw new Error("The last Saturday must be after the first.");
  return saturdaysBetween(firstSaturday, lastSaturday).map((arrivalDate) => {
    const pkg = defaultPackageFor(arrivalDate);
    return pkg
      ? { arrivalDate, packageType: pkg, open: true, notes: null }
      : {
          arrivalDate,
          packageType: "self_drive",
          open: false,
          notes: "Outside the usual season months — choose a package before opening.",
        };
  });
}

export interface PriceSeed {
  packageType: PackageType;
  anglerPence: number;
  elfExclusiveAnglerPence: number;
  elfAnglerPence?: number | null;
  nonAnglerPence: number;
  foodPackagePence: number | null;
}

/**
 * Starting prices for a brand-new season when there's no previous season to copy.
 * Taken from lesquis.com in October 2026 (2027 angler prices; 2026 non-angler and food prices).
 * These MUST be confirmed by Les Quis (open question Q5) — the settings screen flags them.
 */
export const WEBSITE_PRICES_OCT_2026: PriceSeed[] = [
  {
    packageType: "full_package",
    anglerPence: 94_500,
    elfExclusiveAnglerPence: 99_500,
    nonAnglerPence: 29_500,
    foodPackagePence: null,
  },
  {
    packageType: "self_drive",
    anglerPence: 46_000,
    elfExclusiveAnglerPence: 49_500,
    nonAnglerPence: 20_000,
    foodPackagePence: 23_500,
  },
];

/** "945" or "945.50" or "£945" → 94500 pence. Returns null if not a valid amount. */
export function poundsToPence(input: string): number | null {
  const cleaned = input.replace(/[£,\s]/g, "");
  if (cleaned === "") return null;
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) return null;
  const [whole, frac = ""] = cleaned.split(".");
  return Number(whole) * 100 + Number(frac.padEnd(2, "0"));
}

export function penceToPounds(p: number | null): string {
  if (p === null) return "";
  return (p / 100).toFixed(2).replace(/\.00$/, "");
}
