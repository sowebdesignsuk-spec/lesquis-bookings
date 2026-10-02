import { db } from "@/db";
import { getWooSettings, upsertWooOrder, verifyWooSignature, type WooOrder } from "@/lib/bait/service";

/**
 * POST /api/woocommerce/webhook — order created/updated in the lesquis.com bait shop.
 * Set up in WooCommerce → Settings → Advanced → Webhooks (see Settings → Bait shop).
 */
export async function POST(req: Request) {
  const raw = await req.text();
  if (raw.length > 512_000) return new Response("Too large", { status: 413 });
  const settings = await getWooSettings(db());
  if (!settings?.secret) return new Response("Bait shop link isn't set up", { status: 503 });

  // WooCommerce's test "ping" when a webhook is saved: form-encoded webhook_id=…
  if (/^webhook_id=\d+$/.test(raw.trim())) return Response.json({ ok: true, ping: true });

  if (!verifyWooSignature(raw, req.headers.get("x-wc-webhook-signature"), settings.secret))
    return new Response("Invalid signature", { status: 401 });
  if (!settings.enabled) return Response.json({ ok: true, ignored: "switched off" });

  const topic = req.headers.get("x-wc-webhook-topic") ?? "";
  if (topic && !topic.startsWith("order.")) return Response.json({ ok: true, ignored: topic });

  let order: WooOrder;
  try {
    order = JSON.parse(raw);
  } catch {
    return new Response("Bad JSON", { status: 400 });
  }
  if (!order || typeof order.id !== "number") return new Response("Not an order", { status: 400 });
  try {
    const r = await upsertWooOrder(db(), order);
    return Response.json({ ok: true, matched: !!r.bookingId });
  } catch (e) {
    console.error("[woocommerce] order failed", e);
    return new Response("Processing failed", { status: 500 });
  }
}
