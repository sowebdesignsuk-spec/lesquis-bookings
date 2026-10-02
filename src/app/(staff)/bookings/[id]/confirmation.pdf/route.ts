import { getCurrentUser } from "@/lib/auth/session";
import { pdfResponse } from "@/lib/documents/http";

/** Staff download of the booking's confirmation PDF. */
export async function GET(req: Request, ctx: RouteContext<"/bookings/[id]/confirmation.pdf">) {
  const user = await getCurrentUser();
  if (!user || user.role === "customer" || user.role === "bailiff") return new Response("Not allowed", { status: 403 });
  const { id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/.test(id)) return new Response("Not found", { status: 404 });
  return pdfResponse(id, "confirmation", new URL(req.url).searchParams.has("view"));
}
