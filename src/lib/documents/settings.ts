/** Business details printed on PDF confirmations and invoices. Stored in app_settings. */
import { eq } from "drizzle-orm";
import { type Database, schema } from "@/db";

export interface BusinessDetails {
  name: string;
  address: string | null;
  phone: string | null;
  email: string | null;
  website: string | null;
  vatNumber: string | null;
  companyNumber: string | null;
  /** Small print at the foot of every document, e.g. cancellation terms. */
  terms: string | null;
}

export const DEFAULT_BUSINESS: BusinessDetails = {
  name: "Les Quis",
  address: null,
  phone: "+44 (0)7711 594854",
  email: null,
  website: "www.lesquis.com",
  vatNumber: null,
  companyNumber: null,
  terms: null,
};

const KEY = "business_details";

export async function getBusinessDetails(db: Database): Promise<BusinessDetails> {
  const [row] = await db.select().from(schema.appSettings).where(eq(schema.appSettings.key, KEY));
  return { ...DEFAULT_BUSINESS, ...((row?.value as Partial<BusinessDetails> | undefined) ?? {}) };
}

export function validateBusinessDetails(input: Record<string, string | undefined>): BusinessDetails {
  const t = (k: string, max = 200) => (input[k] ?? "").trim().slice(0, max) || null;
  const name = t("name", 120);
  if (!name) throw new Error("Enter the business name.");
  const email = t("email");
  if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error("That email address doesn't look right.");
  return {
    name,
    address: t("address", 400),
    phone: t("phone", 60),
    email,
    website: t("website", 120),
    vatNumber: t("vatNumber", 40),
    companyNumber: t("companyNumber", 40),
    terms: t("terms", 1500),
  };
}

export async function saveBusinessDetails(db: Database, value: BusinessDetails, actor: { id: string; label: string }) {
  await db
    .insert(schema.appSettings)
    .values({ key: KEY, value, updatedByUserId: actor.id })
    .onConflictDoUpdate({ target: schema.appSettings.key, set: { value, updatedByUserId: actor.id } });
  await db.insert(schema.activity).values({ action: "settings.business_updated", details: { name: value.name }, actorUserId: actor.id, actorLabel: actor.label });
}
