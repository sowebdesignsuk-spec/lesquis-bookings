import { db } from "@/db";
import { pdfResponse } from "@/lib/documents/http";
import { portalBooking } from "@/lib/portal/service";
import { requireCustomer } from "@/lib/portal/session";

/** Customer download of their own booking's confirmation PDF. */
export async function GET(req: Request, ctx: RouteContext<"/my/bookings/[id]/confirmation.pdf">) {
  const customer = await requireCustomer();
  const { id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/.test(id) || !(await portalBooking(db(), customer.id, id))) return new Response("Not found", { status: 404 });
  return pdfResponse(id, "confirmation", new URL(req.url).searchParams.has("view"));
}
