/**
 * Season and week helpers. Every trip runs Saturday to Saturday (7 nights).
 * Dates are handled as ISO calendar dates ("YYYY-MM-DD") to avoid timezone drift.
 */

export type PackageType = "full_package" | "self_drive";

export const PACKAGE_LABELS: Record<PackageType, string> = {
  full_package: "Full Holiday Package (coach, ferry & food)",
  self_drive: "Self Drive",
};

/**
 * Default package by arrival month (from lesquis.com, October 2026):
 * Coach & Ferry in April, May, August, September; Self Drive in June, July, October.
 * Each trip week stores its own package, so these are only defaults for new seasons.
 */
const DEFAULT_PACKAGE_BY_MONTH: Record<number, PackageType> = {
  4: "full_package",
  5: "full_package",
  6: "self_drive",
  7: "self_drive",
  8: "full_package",
  9: "full_package",
  10: "self_drive",
};

function parse(iso: string): Date {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) throw new Error(`Invalid date: ${iso}`);
  const d = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== iso)
    throw new Error(`Invalid date: ${iso}`);
  return d;
}

const fmt = (d: Date) => d.toISOString().slice(0, 10);

export function isSaturday(iso: string): boolean {
  return parse(iso).getUTCDay() === 6;
}

export function departureDate(arrivalIso: string): string {
  const d = parse(arrivalIso);
  d.setUTCDate(d.getUTCDate() + 7);
  return fmt(d);
}

export function defaultPackageFor(arrivalIso: string): PackageType | null {
  const month = parse(arrivalIso).getUTCMonth() + 1;
  return DEFAULT_PACKAGE_BY_MONTH[month] ?? null;
}

/** All Saturdays from `firstIso` to `lastIso` inclusive. */
export function saturdaysBetween(firstIso: string, lastIso: string): string[] {
  if (!isSaturday(firstIso)) throw new Error(`${firstIso} is not a Saturday`);
  const out: string[] = [];
  const d = parse(firstIso);
  const end = parse(lastIso).getTime();
  while (d.getTime() <= end) {
    out.push(fmt(d));
    d.setUTCDate(d.getUTCDate() + 7);
  }
  return out;
}

/** Balance is due `weeksBefore` weeks before arrival (default 8). */
export function balanceDueDate(arrivalIso: string, weeksBefore = 8): string {
  const d = parse(arrivalIso);
  d.setUTCDate(d.getUTCDate() - weeksBefore * 7);
  return fmt(d);
}

/** Booked inside the balance window → full payment due at booking (open question Q6). */
export function isInsideBalanceWindow(arrivalIso: string, bookedOnIso: string, weeksBefore = 8): boolean {
  return parse(bookedOnIso).getTime() >= parse(balanceDueDate(arrivalIso, weeksBefore)).getTime();
}

/**
 * Which season to show by default: the current year's if it exists, otherwise the next one
 * coming up, otherwise the most recent.
 */
export function defaultSeasonYear(years: number[], thisYear: number): number | undefined {
  if (!years.length) return undefined;
  if (years.includes(thisYear)) return thisYear;
  const upcoming = years.filter((y) => y > thisYear).sort((a, b) => a - b);
  return upcoming[0] ?? Math.max(...years);
}
