/** Payment settings edited by admins: bank details for transfers and when card payments are offered. */
import { eq } from "drizzle-orm";
import { type Database, schema } from "@/db";
import { BookingError } from "@/lib/bookings/service";

export interface BankDetails {
  accountName: string;
  bankName: string;
  sortCode: string; // "12-34-56"
  accountNumber: string; // 8 digits
  iban: string | null;
  bic: string | null;
  /** Extra line shown to customers, e.g. "Transfers usually arrive within 2 hours". */
  note: string | null;
}

/** When customers may pay by card: never, deposits only, or deposits and balances. */
export type CardMode = "off" | "deposits" | "all";
export type PayChoice = "deposit" | "full";

export interface PaymentSettings {
  bank: BankDetails | null;
  cardMode: CardMode;
}

const KEYS = { bank: "bank_details", cardMode: "card_mode" } as const;
export const DEFAULT_CARD_MODE: CardMode = "deposits";

export async function getPaymentSettings(db: Database): Promise<PaymentSettings> {
  const rows = await db.select().from(schema.appSettings);
  const byKey = new Map(rows.map((r) => [r.key, r.value]));
  const bank = (byKey.get(KEYS.bank) as BankDetails | undefined) ?? null;
  const mode = byKey.get(KEYS.cardMode) as CardMode | undefined;
  return { bank: bank?.accountNumber ? bank : null, cardMode: mode ?? DEFAULT_CARD_MODE };
}

/** "12 34 56", "123456" → "12-34-56" */
export function normaliseSortCode(input: string): string | null {
  const digits = input.replace(/\D/g, "");
  return digits.length === 6 ? `${digits.slice(0, 2)}-${digits.slice(2, 4)}-${digits.slice(4)}` : null;
}

export function normaliseAccountNumber(input: string): string | null {
  const digits = input.replace(/\D/g, "");
  return digits.length === 8 ? digits : null;
}

export function validateBankDetails(input: Record<string, string | undefined>): BankDetails {
  const accountName = (input.accountName ?? "").trim();
  const bankName = (input.bankName ?? "").trim();
  if (!accountName) throw new BookingError("Enter the account name customers should pay.");
  if (!bankName) throw new BookingError("Enter the bank name.");
  const sortCode = normaliseSortCode(input.sortCode ?? "");
  if (!sortCode) throw new BookingError("The sort code should be 6 digits, e.g. 12-34-56.");
  const accountNumber = normaliseAccountNumber(input.accountNumber ?? "");
  if (!accountNumber) throw new BookingError("The account number should be 8 digits.");
  const iban = (input.iban ?? "").replace(/\s/g, "").toUpperCase() || null;
  if (iban && !/^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(iban)) throw new BookingError("That IBAN doesn't look right.");
  const bic = (input.bic ?? "").trim().toUpperCase() || null;
  if (bic && !/^[A-Z0-9]{8}([A-Z0-9]{3})?$/.test(bic)) throw new BookingError("The BIC/SWIFT code should be 8 or 11 characters.");
  const note = (input.note ?? "").trim().slice(0, 300) || null;
  return { accountName, bankName, sortCode, accountNumber, iban, bic, note };
}

export async function savePaymentSettings(
  db: Database,
  input: { bank: BankDetails; cardMode: CardMode },
  actor: { id: string; label: string },
) {
  for (const [key, value] of [
    [KEYS.bank, input.bank],
    [KEYS.cardMode, input.cardMode],
  ] as const) {
    await db
      .insert(schema.appSettings)
      .values({ key, value, updatedByUserId: actor.id })
      .onConflictDoUpdate({ target: schema.appSettings.key, set: { value, updatedByUserId: actor.id } });
  }
  await db.insert(schema.activity).values({
    action: "settings.payments_updated",
    details: { cardMode: input.cardMode, bankAccountEnding: input.bank.accountNumber.slice(-4) },
    actorUserId: actor.id,
    actorLabel: actor.label,
  });
}

/** Is card payment allowed for this choice? (Stripe must also be connected.) */
export function cardAllowed(mode: CardMode, choice: PayChoice, stripeConnected: boolean): boolean {
  if (!stripeConnected || mode === "off") return false;
  return mode === "all" || choice === "deposit";
}

export async function clearCardMode(db: Database) {
  await db.delete(schema.appSettings).where(eq(schema.appSettings.key, KEYS.cardMode));
}
