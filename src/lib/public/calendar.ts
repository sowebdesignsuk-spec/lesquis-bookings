/**
 * Public (website) availability: for a party, which Saturdays are bookable?
 *
 * Deliberately returns only `bookable: true/false` per week — never counts, lake
 * totals or reasons — so nothing about capacity can be read from the browser.
 */
import { type Allocation, type BookingType, type CapacitySettings, isBookable, validateWeek } from "@/lib/capacity/engine";
import { calculateQuote, type DepositRules, type PriceRow } from "@/lib/pricing/quote";
import type { PackageType } from "@/lib/pricing/season";

export interface PublicRequest {
  anglers: number;
  nonAnglers: number;
  lake: BookingType;
}

export interface PublicWeekInput {
  arrivalDate: string;
  packageType: PackageType;
  open: boolean;
  seasonYear: number;
}

export interface PublicSeasonInput {
  year: number;
  publicBookingOpen: boolean;
  capacity: CapacitySettings;
  deposit: DepositRules;
  prices: PriceRow[];
}

export interface PublicEstimate {
  totalPence: number;
  depositPence: number;
  foodPackagePence: number | null;
}

export interface PublicWeek {
  date: string;
  packageType: PackageType;
  bookable: boolean;
}

export interface PublicCalendar {
  partyValid: boolean;
  /** Friendly explanation when the party can never fit the chosen lake option. */
  partyMessage?: string;
  weeks: PublicWeek[];
  /** Estimates per season year and package, for the visitor's party. */
  estimates: Record<string, PublicEstimate>;
}

export const PUBLIC_LIMITS = { maxAnglers: 10, maxNonAnglers: 4 };

const LAKE_HINTS: Partial<Record<BookingType, (s: CapacitySettings) => string>> = {
  elf_exclusive: (s) =>
    s.elfExclusiveMin > 1
      ? `Elf Lake can be booked exclusively by groups of ${s.elfExclusiveMin} to ${s.elfSwims} anglers.`
      : `Elf Lake can be booked exclusively by groups of up to ${s.elfSwims} anglers.`,
  bay_exclusive: (s) =>
    s.bayExclusiveMin === s.bayExclusiveMax
      ? `Bay Lake can be booked exclusively by a group of ${s.bayExclusiveMax} anglers.`
      : `Bay Lake can be booked exclusively by groups of ${s.bayExclusiveMin} to ${s.bayExclusiveMax} anglers.`,
  bay: (s) => `Bay Lake takes up to ${s.bay} anglers. For larger groups, choose the draw.`,
  elf: (s) => `Elf Lake has ${s.elfSwims} swims. For larger groups, choose Old, Long & Elf.`,
};

export function buildPublicCalendar(input: {
  request: PublicRequest;
  weeks: PublicWeekInput[];
  seasons: PublicSeasonInput[];
  allocations: Map<string, Allocation[]>;
  today: string;
}): PublicCalendar {
  const { request, today } = input;
  const seasons = new Map(input.seasons.filter((s) => s.publicBookingOpen).map((s) => [s.year, s]));

  // Can this party ever fit this lake option (in an empty week)?
  const anySeason = input.seasons.find((s) => s.publicBookingOpen);
  if (anySeason) {
    const problems = validateWeek([{ type: request.lake, anglers: request.anglers }], anySeason.capacity);
    if (problems.length) {
      const hint = LAKE_HINTS[request.lake]?.(anySeason.capacity) ?? problems[0].message;
      return { partyValid: false, partyMessage: hint, weeks: [], estimates: {} };
    }
  }

  const weeks: PublicWeek[] = input.weeks
    .filter((w) => seasons.has(w.seasonYear) && w.arrivalDate > today)
    .sort((a, b) => a.arrivalDate.localeCompare(b.arrivalDate))
    .map((w) => {
      const season = seasons.get(w.seasonYear)!;
      const bookable =
        w.open &&
        isBookable(input.allocations.get(w.arrivalDate) ?? [], { type: request.lake, anglers: request.anglers }, season.capacity);
      return { date: w.arrivalDate, packageType: w.packageType, bookable };
    });

  const estimates: Record<string, PublicEstimate> = {};
  for (const s of seasons.values()) {
    for (const price of s.prices) {
      const q = calculateQuote(
        price,
        { bookingType: request.lake, anglers: request.anglers, nonAnglers: request.nonAnglers },
        s.deposit,
      );
      estimates[`${s.year}:${price.packageType}`] = {
        totalPence: q.totalPence,
        depositPence: q.depositPence,
        foodPackagePence: price.foodPackagePence,
      };
    }
  }

  return { partyValid: true, weeks, estimates };
}
