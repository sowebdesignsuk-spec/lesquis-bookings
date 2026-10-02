/**
 * Customer portal sign-in links. Shared by the portal's own sign-in page and the staff
 * "invite to portal" button. Links last 24 hours for customers (they may open the email later).
 */
import { and, count, eq, gt, sql } from "drizzle-orm";
import { type Database, schema } from "@/db";
import { generateToken, hashToken, MAGIC_LINK_RATE_LIMIT, normaliseEmail } from "@/lib/auth/tokens";
import { linkDelivery } from "@/lib/auth/delivery";
import { sendEmail } from "@/lib/email/send";
import { portalLinkEmail } from "@/lib/email/templates";
import { appUrl } from "@/lib/payments/stripe";

export const PORTAL_LINK_HOURS = 24;

export type PortalLinkResult =
  | { status: "sent" }
  | { status: "screen"; link: string }
  | { status: "no-account" }
  | { status: "rate-limited" }
  | { status: "unavailable" };

export async function issuePortalLink(
  db: Database,
  rawEmail: string,
  opts: { invited: boolean; baseUrl?: string },
): Promise<PortalLinkResult> {
  const email = normaliseEmail(rawEmail);
  const [customer] = await db
    .select()
    .from(schema.customers)
    .where(sql`lower(${schema.customers.email}) = ${email}`);
  if (!customer) return { status: "no-account" };
  const [{ n: bookings }] = await db
    .select({ n: count() })
    .from(schema.bookings)
    .where(eq(schema.bookings.customerId, customer.id));
  if (!bookings) return { status: "no-account" };

  const delivery = linkDelivery(process.env);
  if (delivery === "unavailable" && !opts.invited) return { status: "unavailable" };

  const since = new Date(Date.now() - 15 * 60_000);
  const [{ n }] = await db
    .select({ n: count() })
    .from(schema.magicLinks)
    .where(and(eq(schema.magicLinks.email, email), eq(schema.magicLinks.purpose, "customer"), gt(schema.magicLinks.createdAt, since)));
  if (n >= MAGIC_LINK_RATE_LIMIT + (opts.invited ? 2 : 0)) return { status: "rate-limited" };

  const token = generateToken();
  await db.insert(schema.magicLinks).values({
    tokenHash: hashToken(token),
    email,
    purpose: "customer",
    expiresAt: new Date(Date.now() + PORTAL_LINK_HOURS * 3600_000),
  });
  const link = `${opts.baseUrl ?? appUrl()}/my/verify?token=${encodeURIComponent(token)}`;

  if (delivery !== "email") return delivery === "screen" ? { status: "screen", link } : { status: "unavailable" };
  const mail = portalLinkEmail({ firstName: customer.firstName, link, minutes: PORTAL_LINK_HOURS * 60, invited: opts.invited });
  const sent = await sendEmail({ to: email, ...mail });
  return sent.ok ? { status: "sent" } : { status: "unavailable" };
}

/** Consume a customer link (once) and return the customer it belongs to. */
export async function consumePortalLink(db: Database, token: string) {
  const [link] = await db
    .update(schema.magicLinks)
    .set({ usedAt: new Date() })
    .where(
      and(
        eq(schema.magicLinks.tokenHash, hashToken(token)),
        eq(schema.magicLinks.purpose, "customer"),
        sql`${schema.magicLinks.usedAt} is null`,
        gt(schema.magicLinks.expiresAt, new Date()),
      ),
    )
    .returning({ email: schema.magicLinks.email });
  if (!link) return null;
  const [customer] = await db
    .select({ id: schema.customers.id })
    .from(schema.customers)
    .where(sql`lower(${schema.customers.email}) = ${link.email}`);
  return customer ?? null;
}
