import { z } from "zod";
import { db } from "@/db";
import { PUBLIC_LIMITS } from "@/lib/public/calendar";
import { isSameOrigin, json } from "@/lib/public/http";
import { getPublicCalendar } from "@/lib/public/service";

const query = z.object({
  anglers: z.coerce.number().int().min(1).max(PUBLIC_LIMITS.maxAnglers),
  nonAnglers: z.coerce.number().int().min(0).max(PUBLIC_LIMITS.maxNonAnglers).default(0),
  lake: z.enum(["draw", "bay", "elf", "elf_exclusive", "bay_exclusive"]),
});

/** GET /api/public/availability?anglers=4&nonAnglers=1&lake=draw → bookable yes/no per Saturday. */
export async function GET(req: Request) {
  if (!isSameOrigin(req)) return json({ error: "Not allowed" }, 403);
  const params = Object.fromEntries(new URL(req.url).searchParams);
  const parsed = query.safeParse(params);
  if (!parsed.success) return json({ error: "Please check your party details." }, 400);
  try {
    return json(await getPublicCalendar(db(), parsed.data));
  } catch (e) {
    console.error("[public] availability failed", e);
    return json({ error: "Availability is unavailable right now. Please call us." }, 500);
  }
}
