import { and, asc, eq, gte } from "drizzle-orm";
import { db, schema } from "@/db";

/** Open Saturdays from today onwards, for date pickers. */
export async function upcomingWeeks() {
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Europe/London" });
  return db()
    .select({ arrivalDate: schema.tripWeeks.arrivalDate, packageType: schema.tripWeeks.packageType, open: schema.tripWeeks.open })
    .from(schema.tripWeeks)
    .where(and(gte(schema.tripWeeks.arrivalDate, today), eq(schema.tripWeeks.open, true)))
    .orderBy(asc(schema.tripWeeks.arrivalDate));
}

/** Price rows for seasons with upcoming weeks (for the live price on booking forms). */
export async function listPrices() {
  const year = Number(new Date().toLocaleDateString("en-CA", { timeZone: "Europe/London" }).slice(0, 4));
  return db().select().from(schema.prices).where(gte(schema.prices.seasonYear, year));
}
