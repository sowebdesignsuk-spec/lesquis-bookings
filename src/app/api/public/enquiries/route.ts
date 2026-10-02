import { later } from "@/lib/later";
import { z } from "zod";
import { db } from "@/db";
import { PUBLIC_LIMITS } from "@/lib/public/calendar";
import { isSameOrigin, json } from "@/lib/public/http";
import { submitWebsiteEnquiry } from "@/lib/public/service";
import { trackLeadEverywhere } from "@/lib/tracking";
import { cleanAttribution } from "@/lib/tracking/meta";

const body = z.object({
  arrivalDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  anglers: z.number().int().min(1).max(PUBLIC_LIMITS.maxAnglers),
  nonAnglers: z.number().int().min(0).max(PUBLIC_LIMITS.maxNonAnglers),
  lake: z.enum(["draw", "bay", "elf", "elf_exclusive", "bay_exclusive"]),
  firstName: z.string().trim().min(1, "Please enter your first name.").max(80),
  lastName: z.string().trim().min(1, "Please enter your last name.").max(80),
  email: z.email("Please enter a valid email address.").max(200),
  phone: z.string().trim().min(6, "Please enter a phone number.").max(40),
  message: z.string().max(3000).optional(),
  consent: z.literal(true, { message: "Please tick the box so we can contact you." }),
  idempotencyKey: z.string().min(16).max(80),
  // Spam protection
  trap: z.string().max(200).optional(), // hidden field: real visitors never fill it in
  startedAt: z.number().int(),
  // Where the visitor came from (captured by /embed.js); cleaned on the server.
  attribution: z.record(z.string(), z.unknown()).optional(),
});

const MIN_FILL_MS = 3000;

/** POST /api/public/enquiries — a booking enquiry from the website widget. */
export async function POST(req: Request) {
  if (!isSameOrigin(req)) return json({ error: "Not allowed" }, 403);
  const raw = await req.json().catch(() => null);
  const parsed = body.safeParse(raw);
  if (!parsed.success) return json({ error: parsed.error.issues[0]?.message ?? "Please check the form." }, 400);
  const v = parsed.data;

  // Bots: pretend it worked, store nothing — but log it so a wrongly blocked enquiry is visible.
  const reason = v.trap?.trim() ? "hidden field filled" : Date.now() - v.startedAt < MIN_FILL_MS ? "submitted too fast" : null;
  if (reason) {
    console.warn(`[public] enquiry discarded as spam (${reason}) for ${v.email}`);
    return json({ ok: true, waitlist: false });
  }

  try {
    const database = db();
    const result = await submitWebsiteEnquiry(database, { ...v, attribution: cleanAttribution(v.attribution) });
    if (!result.ok) return json({ error: result.error }, 422);
    if (result.created) {
      const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || null;
      const userAgent = req.headers.get("user-agent");
      // Facebook Conversions API "Lead" — after the response, so it never slows the visitor down.
      later(() => trackLeadEverywhere(database, result.enquiryId, { ip, userAgent, estimatePence: result.estimatePence }));
    }
    return json({ ok: true, waitlist: result.waitlist });
  } catch (e) {
    console.error("[public] enquiry failed", e);
    return json({ error: "Sorry, something went wrong. Please call us on +44 (0)7711 594854." }, 500);
  }
}
