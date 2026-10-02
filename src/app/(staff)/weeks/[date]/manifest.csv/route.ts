import { getCurrentUser } from "@/lib/auth/session";
import { manifestCsv } from "@/lib/manifest";
import { weekDetail } from "@/lib/queries";
import { db } from "@/db";
import { swimsForWeek } from "@/lib/draw/service";

/** CSV download of the week's passenger manifest (active bookings only). */
export async function GET(_req: Request, ctx: RouteContext<"/weeks/[date]/manifest.csv">) {
  const user = await getCurrentUser();
  if (!user || user.role === "customer") return new Response("Not signed in", { status: 401 });
  const { date } = await ctx.params;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return new Response("Bad date", { status: 400 });
  const data = await weekDetail(date);
  if (!data) return new Response("Week not found", { status: 404 });
  const body = "﻿" + manifestCsv(data.bookings, data.passengers, await swimsForWeek(db(), date)); // BOM so Excel reads UTF-8
  return new Response(body, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="les-quis-manifest-${date}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
