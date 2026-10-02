import { db } from "@/db";
import { runDailyJobs } from "@/lib/jobs/daily";

/**
 * Called once a day by Vercel Cron (vercel.json). Vercel sends
 * "Authorization: Bearer <CRON_SECRET>" — anything else is refused.
 */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) {
    return new Response("Unauthorized", { status: 401 });
  }
  const result = await runDailyJobs(db());
  console.info("[cron] daily", JSON.stringify(result));
  return Response.json({ ok: true, ...result });
}
