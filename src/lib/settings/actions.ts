"use server";

import { and, desc, eq, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { db, schema } from "@/db";
import { requireUser } from "@/lib/auth/session";
import { normaliseEmail } from "@/lib/auth/tokens";
import { buildSeasonWeeks, poundsToPence, WEBSITE_PRICES_OCT_2026 } from "./season-setup";

import type { ActionState } from "@/lib/action-state";

const fail = (message: string): ActionState => ({ ok: false, message });
const int = (min: number, max: number) => z.coerce.number().int().min(min).max(max);
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose a date.");

async function log(actor: { id: string; email: string }, action: string, details: Record<string, unknown>) {
  await db().insert(schema.activity).values({ action, details, actorUserId: actor.id, actorLabel: actor.email });
}

/* ---------- Seasons ---------- */

const createSeasonSchema = z.object({
  firstSaturday: isoDate,
  lastSaturday: isoDate,
});

export async function createSeason(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireUser(["admin"]);
  const parsed = createSeasonSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Check the dates.");
  const { firstSaturday, lastSaturday } = parsed.data;
  const year = Number(firstSaturday.slice(0, 4));
  if (Number(lastSaturday.slice(0, 4)) !== year) return fail("A season must start and end in the same year.");

  let weeks;
  try {
    weeks = buildSeasonWeeks(firstSaturday, lastSaturday);
  } catch (e) {
    return fail((e as Error).message);
  }

  const [exists] = await db().select({ y: schema.seasons.year }).from(schema.seasons).where(eq(schema.seasons.year, year));
  if (exists) return fail(`The ${year} season already exists.`);

  // Copy settings and prices from the most recent season, if there is one.
  const [previous] = await db().select().from(schema.seasons).orderBy(desc(schema.seasons.year)).limit(1);
  const previousPrices = previous
    ? await db().select().from(schema.prices).where(eq(schema.prices.seasonYear, previous.year))
    : [];

  await db().transaction(async (tx) => {
    await tx.insert(schema.seasons).values({
      year,
      firstSaturday,
      lastSaturday,
      ...(previous && {
        drawPool: previous.drawPool,
        oldLongSwims: previous.oldLongSwims,
        elfSwims: previous.elfSwims,
        elfExclusiveMin: previous.elfExclusiveMin,
        bay: previous.bay,
        bayExclusiveMin: previous.bayExclusiveMin,
        bayExclusiveMax: previous.bayExclusiveMax,
        depositPerAnglerPence: previous.depositPerAnglerPence,
        depositPerNonAnglerPence: previous.depositPerNonAnglerPence,
        balanceWeeksBefore: previous.balanceWeeksBefore,
        holdHours: previous.holdHours,
      }),
    });
    await tx
      .insert(schema.tripWeeks)
      .values(weeks.map((w) => ({ ...w, seasonYear: year })))
      .onConflictDoNothing();
    const priceSeeds = previousPrices.length ? previousPrices : WEBSITE_PRICES_OCT_2026;
    await tx.insert(schema.prices).values(
      priceSeeds.map((p) => ({
        seasonYear: year,
        packageType: p.packageType,
        anglerPence: p.anglerPence,
        elfExclusiveAnglerPence: p.elfExclusiveAnglerPence,
        elfAnglerPence: p.elfAnglerPence ?? null,
        nonAnglerPence: p.nonAnglerPence,
        foodPackagePence: p.foodPackagePence,
      })),
    );
  });

  await log(user, "settings.season.created", { year, firstSaturday, lastSaturday, weeks: weeks.length });
  redirect(`/settings/seasons/${year}?created=1`);
}

const seasonRulesSchema = z
  .object({
    year: int(2000, 2100),
    drawPool: int(1, 100),
    oldLongSwims: int(0, 100),
    elfSwims: int(0, 50),
    elfExclusiveMin: int(1, 50),
    bay: int(0, 50),
    bayExclusiveMin: int(1, 50),
    bayExclusiveMax: int(1, 50),
    depositPerAngler: z.string(),
    depositPerNonAngler: z.string(),
    balanceWeeksBefore: int(0, 52),
    holdHours: int(1, 24 * 14),
    publicBookingOpen: z.string().optional(),
  })
  .refine((v) => v.elfExclusiveMin <= v.elfSwims, { message: "Elf exclusive minimum can't exceed Elf swims." })
  .refine((v) => v.bayExclusiveMin <= v.bayExclusiveMax, { message: "Bay exclusive minimum can't exceed its maximum." })
  .refine((v) => v.oldLongSwims + v.elfSwims >= v.drawPool, {
    message: "Old + Long swims plus Elf swims must be at least the draw pool.",
  });

export async function updateSeasonRules(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireUser(["admin"]);
  const parsed = seasonRulesSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Check the values.");
  const v = parsed.data;
  const depositPerAnglerPence = poundsToPence(v.depositPerAngler);
  const depositPerNonAnglerPence = poundsToPence(v.depositPerNonAngler || "0");
  if (depositPerAnglerPence === null || depositPerNonAnglerPence === null) return fail("Enter deposits in pounds, e.g. 250.");

  const values = {
    drawPool: v.drawPool,
    oldLongSwims: v.oldLongSwims,
    elfSwims: v.elfSwims,
    elfExclusiveMin: v.elfExclusiveMin,
    bay: v.bay,
    bayExclusiveMin: v.bayExclusiveMin,
    bayExclusiveMax: v.bayExclusiveMax,
    depositPerAnglerPence,
    depositPerNonAnglerPence,
    balanceWeeksBefore: v.balanceWeeksBefore,
    holdHours: v.holdHours,
    publicBookingOpen: v.publicBookingOpen === "on",
  };
  await db().update(schema.seasons).set(values).where(eq(schema.seasons.year, v.year));
  await log(user, "settings.season.rules_updated", { year: v.year, ...values });
  revalidatePath(`/settings/seasons/${v.year}`);
  return { ok: true, message: "Season rules saved." };
}

export async function updatePrices(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireUser(["admin"]);
  const year = Number(formData.get("year"));
  if (!Number.isInteger(year)) return fail("Missing season.");
  type PriceValues = {
    anglerPence: number;
    elfAnglerPence: number | null;
    elfExclusiveAnglerPence: number;
    nonAnglerPence: number;
    foodPackagePence: number | null;
  };
  const updates: Array<{ packageType: "full_package" | "self_drive"; values: PriceValues }> = [];

  for (const pkg of ["full_package", "self_drive"] as const) {
    const read = (f: string) => String(formData.get(`${pkg}.${f}`) ?? "");
    const angler = poundsToPence(read("angler"));
    const elf = poundsToPence(read("elf"));
    const elfSharedRaw = read("elfShared");
    const elfShared = elfSharedRaw.trim() === "" ? null : poundsToPence(elfSharedRaw);
    if (elfSharedRaw.trim() !== "" && elfShared === null) return fail("Enter the Elf (shared) price in pounds, or leave it blank.");
    const nonAngler = poundsToPence(read("nonAngler"));
    const foodRaw = read("food");
    const food = foodRaw.trim() === "" ? null : poundsToPence(foodRaw);
    if (angler === null || elf === null || nonAngler === null || (foodRaw.trim() !== "" && food === null))
      return fail("Enter every price in pounds, e.g. 945. Leave food blank if it's included.");
    updates.push({
      packageType: pkg,
      values: { anglerPence: angler, elfAnglerPence: elfShared, elfExclusiveAnglerPence: elf, nonAnglerPence: nonAngler, foodPackagePence: food },
    });
  }

  for (const u of updates) {
    await db()
      .insert(schema.prices)
      .values({ seasonYear: year, packageType: u.packageType, ...u.values })
      .onConflictDoUpdate({ target: [schema.prices.seasonYear, schema.prices.packageType], set: u.values });
  }
  await log(user, "settings.prices.updated", { year, prices: updates });
  revalidatePath(`/settings/seasons/${year}`);
  return { ok: true, message: "Prices saved." };
}

const weekSchema = z.object({
  arrivalDate: isoDate,
  packageType: z.enum(["full_package", "self_drive"]),
  open: z.string().optional(),
  notes: z.string().max(500).optional(),
});

export async function updateWeek(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireUser(["admin"]);
  const parsed = weekSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return fail("Check the week details.");
  const { arrivalDate, packageType, open, notes } = parsed.data;
  const [row] = await db()
    .update(schema.tripWeeks)
    .set({ packageType, open: open === "on", notes: notes?.trim() || null })
    .where(eq(schema.tripWeeks.arrivalDate, arrivalDate))
    .returning({ seasonYear: schema.tripWeeks.seasonYear });
  if (!row) return fail("Week not found.");
  await log(user, "settings.week.updated", { arrivalDate, packageType, open: open === "on", notes });
  revalidatePath(`/settings/seasons/${row.seasonYear}`);
  return { ok: true, message: "Saved" };
}

/* ---------- Staff ---------- */

const staffSchema = z.object({
  email: z.email("Enter a valid email address."),
  name: z.string().trim().max(120).optional(),
  role: z.enum(["admin", "staff", "bailiff"]),
});

export async function addStaff(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireUser(["admin"]);
  const parsed = staffSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Check the details.");
  const email = normaliseEmail(parsed.data.email);
  const [existing] = await db()
    .select({ id: schema.users.id })
    .from(schema.users)
    .where(sql`lower(${schema.users.email}) = ${email}`);
  if (existing) return fail("Someone with that email already has an account.");
  await db().insert(schema.users).values({ email, name: parsed.data.name || null, role: parsed.data.role });
  await log(user, "staff.added", { email, role: parsed.data.role });
  revalidatePath("/settings/staff");
  return { ok: true, message: `${email} added. They can now sign in with their email address.` };
}

const updateStaffSchema = z.object({
  userId: z.uuid(),
  role: z.enum(["admin", "staff", "bailiff"]),
  active: z.string().optional(),
});

export async function updateStaff(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireUser(["admin"]);
  const parsed = updateStaffSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return fail("Check the details.");
  const { userId, role } = parsed.data;
  const active = parsed.data.active === "on";

  if (userId === user.id && (role !== "admin" || !active))
    return fail("You can't remove your own admin access. Ask another admin.");

  if (role !== "admin" || !active) {
    const [{ n }] = await db()
      .select({ n: sql<number>`count(*)::int` })
      .from(schema.users)
      .where(and(eq(schema.users.role, "admin"), eq(schema.users.active, true), sql`${schema.users.id} <> ${userId}`));
    if (n === 0) return fail("There must always be at least one active admin.");
  }

  await db().update(schema.users).set({ role, active }).where(eq(schema.users.id, userId));
  if (!active) await db().delete(schema.sessions).where(eq(schema.sessions.userId, userId)); // sign them out everywhere
  await log(user, "staff.updated", { userId, role, active });
  revalidatePath("/settings/staff");
  return { ok: true, message: "Saved" };
}

/* ---------- Trip information (customer portal) ---------- */

export async function saveTripInfoAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireUser(["admin"]);
  const pkg = formData.get("packageType") === "self_drive" ? "self_drive" : "full_package";
  const { saveTripInfo } = await import("@/lib/portal/service");
  try {
    await saveTripInfo(db(), pkg, String(formData.get("body") ?? ""), { id: user.id, label: user.email });
  } catch (e) {
    return fail((e as Error).message);
  }
  revalidatePath("/settings/trip-info");
  return { ok: true, message: "Saved. Customers see this straight away." };
}

/* ---------- Payments: bank details and card option ---------- */

export async function savePaymentSettingsAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireUser(["admin"]);
  const { validateBankDetails, savePaymentSettings } = await import("@/lib/payments/settings");
  const raw = Object.fromEntries(formData) as Record<string, string>;
  const cardMode = raw.cardMode === "off" || raw.cardMode === "all" ? raw.cardMode : "deposits";
  try {
    const bank = validateBankDetails(raw);
    await savePaymentSettings(db(), { bank, cardMode }, { id: user.id, label: user.email });
  } catch (e) {
    return fail((e as Error).message);
  }
  revalidatePath("/settings/payments");
  return { ok: true, message: "Saved. Customers see these details on their payment page straight away." };
}
