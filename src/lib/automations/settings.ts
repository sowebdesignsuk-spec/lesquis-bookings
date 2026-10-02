/** Which automatic emails are switched on, and their timing. Stored in app_settings. */
import { eq } from "drizzle-orm";
import { type Database, schema } from "@/db";

export interface AutomationSettings {
  /** Customer: "your places are held until …" the day before a provisional hold runs out. */
  holdReminder: boolean;
  /** Customer: balance reminders 14 and 3 days before the due date. */
  balanceReminders: boolean;
  /** Customer: reminder to add party names, this many days before arrival. */
  partyNamesReminder: boolean;
  partyNamesDays: number;
  /** Customer: thank-you after the trip with a review link and "same week next year?". */
  postTrip: boolean;
  postTripRebook: boolean;
  reviewUrl: string | null;
  /** Staff: morning summary email. */
  staffDigest: boolean;
}

export const DEFAULT_AUTOMATIONS: AutomationSettings = {
  holdReminder: true,
  balanceReminders: true,
  partyNamesReminder: true,
  partyNamesDays: 21,
  postTrip: true,
  postTripRebook: true,
  reviewUrl: null,
  staffDigest: true,
};

const KEY = "automations";

export async function getAutomationSettings(db: Database): Promise<AutomationSettings> {
  const [row] = await db.select().from(schema.appSettings).where(eq(schema.appSettings.key, KEY));
  return { ...DEFAULT_AUTOMATIONS, ...((row?.value as Partial<AutomationSettings> | undefined) ?? {}) };
}

export function validateAutomationSettings(input: Record<string, string | undefined>): AutomationSettings {
  const on = (k: string) => input[k] === "on";
  const days = Number(input.partyNamesDays ?? DEFAULT_AUTOMATIONS.partyNamesDays);
  if (!Number.isInteger(days) || days < 8 || days > 90)
    throw new Error("Send the party names reminder between 8 and 90 days before arrival (names lock 7 days before).");
  let reviewUrl = (input.reviewUrl ?? "").trim() || null;
  if (reviewUrl) {
    if (!/^https?:\/\//i.test(reviewUrl)) reviewUrl = `https://${reviewUrl}`;
    try {
      new URL(reviewUrl);
    } catch {
      throw new Error("The review link doesn't look like a web address.");
    }
  }
  return {
    holdReminder: on("holdReminder"),
    balanceReminders: on("balanceReminders"),
    partyNamesReminder: on("partyNamesReminder"),
    partyNamesDays: days,
    postTrip: on("postTrip"),
    postTripRebook: on("postTripRebook"),
    reviewUrl,
    staffDigest: on("staffDigest"),
  };
}

export async function saveAutomationSettings(db: Database, value: AutomationSettings, actor: { id: string; label: string }) {
  await db
    .insert(schema.appSettings)
    .values({ key: KEY, value, updatedByUserId: actor.id })
    .onConflictDoUpdate({ target: schema.appSettings.key, set: { value, updatedByUserId: actor.id } });
  await db.insert(schema.activity).values({
    action: "settings.automations_updated",
    details: { ...value },
    actorUserId: actor.id,
    actorLabel: actor.label,
  });
}
