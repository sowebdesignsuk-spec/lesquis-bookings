/**
 * Quote calculation. All money is integer pence (GBP) — never floating point pounds.
 */
import type { BookingType } from "@/lib/capacity/engine";
import type { PackageType } from "./season";

export interface PriceRow {
  seasonYear: number;
  packageType: PackageType;
  /** Per angler, Old/Long/Bay and the draw. */
  anglerPence: number;
  /** Per angler on an Elf exclusive (2027: the higher Elf rate applies to exclusives only). */
  elfExclusiveAnglerPence: number;
  /** Per angler with a guaranteed shared Elf swim (null = the Elf exclusive price). */
  elfAnglerPence?: number | null;
  /** Per non-angler, excluding food. */
  nonAnglerPence: number;
  /** Food package per person where charged separately (null = included in the package). */
  foodPackagePence: number | null;
}

export interface DepositRules {
  /** £250 per angler. */
  perAnglerPence: number;
  /** Per non-angler deposit (open question Q5 — default 0 until confirmed). */
  perNonAnglerPence: number;
}

export const DEFAULT_DEPOSIT: DepositRules = { perAnglerPence: 25_000, perNonAnglerPence: 0 };

export interface QuoteInput {
  bookingType: BookingType;
  anglers: number;
  nonAnglers: number;
  /** People taking the separately priced food package (Self Drive). */
  foodPackages?: number;
  /** Staff adjustment in pence (positive or negative); requires a reason elsewhere. */
  adjustmentPence?: number;
}

export interface QuoteLine {
  label: string;
  quantity: number;
  unitPence: number;
  totalPence: number;
}

export interface Quote {
  lines: QuoteLine[];
  subtotalPence: number;
  adjustmentPence: number;
  totalPence: number;
  depositPence: number;
}

export function calculateQuote(price: PriceRow, input: QuoteInput, deposit: DepositRules = DEFAULT_DEPOSIT): Quote {
  if (!Number.isInteger(input.anglers) || input.anglers < 1) throw new Error("At least one angler is required");
  if (!Number.isInteger(input.nonAnglers) || input.nonAnglers < 0) throw new Error("Invalid non-angler count");

  const lines: QuoteLine[] = [];
  const anglerUnit =
    input.bookingType === "elf_exclusive"
      ? price.elfExclusiveAnglerPence
      : input.bookingType === "elf"
        ? (price.elfAnglerPence ?? price.elfExclusiveAnglerPence)
        : price.anglerPence;
  lines.push({
    label: input.bookingType === "elf_exclusive" ? "Angler — Elf exclusive" : input.bookingType === "elf" ? "Angler — Elf" : "Angler",
    quantity: input.anglers,
    unitPence: anglerUnit,
    totalPence: anglerUnit * input.anglers,
  });

  if (input.nonAnglers > 0) {
    lines.push({
      label: "Non-angler",
      quantity: input.nonAnglers,
      unitPence: price.nonAnglerPence,
      totalPence: price.nonAnglerPence * input.nonAnglers,
    });
  }

  const food = input.foodPackages ?? 0;
  if (food > 0 && price.foodPackagePence !== null) {
    lines.push({
      label: "Food package",
      quantity: food,
      unitPence: price.foodPackagePence,
      totalPence: price.foodPackagePence * food,
    });
  }

  const subtotalPence = lines.reduce((s, l) => s + l.totalPence, 0);
  const adjustmentPence = input.adjustmentPence ?? 0;
  const totalPence = subtotalPence + adjustmentPence;
  const depositPence = Math.min(
    totalPence,
    deposit.perAnglerPence * input.anglers + deposit.perNonAnglerPence * input.nonAnglers,
  );

  return { lines, subtotalPence, adjustmentPence, totalPence, depositPence };
}

export function formatPence(p: number): string {
  return new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP" }).format(p / 100);
}
