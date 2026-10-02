"use server";

import { and, count, eq, gt, isNull, sql } from "drizzle-orm";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { db, schema } from "@/db";
import { sendEmail } from "@/lib/email/send";
import { signInEmail } from "@/lib/email/templates";
import { linkDelivery } from "./delivery";
import { createSession, destroySession } from "./session";
import {
  generateToken,
  hashToken,
  MAGIC_LINK_MINUTES,
  MAGIC_LINK_RATE_LIMIT,
  normaliseEmail,
  parseAdminEmails,
} from "./tokens";

export interface RequestLinkState {
  status: "idle" | "sent" | "error";
  message?: string;
  /** Only set on preview/local deployments without email configured. */
  devLink?: string;
}

const emailSchema = z.email("Please enter a valid email address.");

async function baseUrl(): Promise<string> {
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  return `${proto}://${host}`;
}

/** Step 1: ask for a sign-in link. Same response whether or not the address is known. */
export async function requestSignInLink(_prev: RequestLinkState, formData: FormData): Promise<RequestLinkState> {
  const parsed = emailSchema.safeParse(String(formData.get("email") ?? ""));
  if (!parsed.success) return { status: "error", message: parsed.error.issues[0]?.message };
  const email = normaliseEmail(parsed.data);

  const delivery = linkDelivery(process.env);
  if (delivery === "unavailable") {
    return { status: "error", message: "Sign-in email isn't set up yet. Please contact the administrator." };
  }

  const generic: RequestLinkState = {
    status: "sent",
    message: "If that address belongs to a Les Quis staff account, a sign-in link is on its way.",
  };

  const [existing] = await db()
    .select({ id: schema.users.id, active: schema.users.active, role: schema.users.role })
    .from(schema.users)
    .where(sql`lower(${schema.users.email}) = ${email}`)
    .limit(1);
  const isBootstrapAdmin = parseAdminEmails(process.env.ADMIN_EMAILS).includes(email);
  const allowed = (existing?.active && existing.role !== "customer") || (!existing && isBootstrapAdmin);
  if (!allowed) return generic;

  // Rate limit: a handful of links per address per window.
  const windowStart = new Date(Date.now() - MAGIC_LINK_MINUTES * 60 * 1000);
  const [{ n }] = await db()
    .select({ n: count() })
    .from(schema.magicLinks)
    .where(and(eq(schema.magicLinks.email, email), gt(schema.magicLinks.createdAt, windowStart)));
  if (n >= MAGIC_LINK_RATE_LIMIT) {
    return { status: "error", message: "Too many sign-in requests. Please wait a few minutes and try again." };
  }

  const token = generateToken();
  await db()
    .insert(schema.magicLinks)
    .values({
      tokenHash: hashToken(token),
      email,
      expiresAt: new Date(Date.now() + MAGIC_LINK_MINUTES * 60 * 1000),
    });
  const link = `${await baseUrl()}/auth/verify?token=${encodeURIComponent(token)}`;

  if (delivery === "screen") {
    return { status: "sent", message: "Email isn't set up on this preview, so here is your sign-in link:", devLink: link };
  }

  const sent = await sendEmail({ to: email, ...signInEmail(link, MAGIC_LINK_MINUTES) });
  if (!sent.ok) return { status: "error", message: "We couldn't send the email just now. Please try again." };
  return generic;
}

/**
 * Step 2: the person clicks "Sign in" on the verify page (a POST), which consumes the token.
 * Using a button rather than signing in on page load stops email link-scanners using up the link.
 */
export async function confirmSignIn(formData: FormData): Promise<void> {
  const token = String(formData.get("token") ?? "");
  if (!token) redirect("/login?error=invalid");

  // Atomically mark the link used so it can only work once.
  const [link] = await db()
    .update(schema.magicLinks)
    .set({ usedAt: new Date() })
    .where(
      and(
        eq(schema.magicLinks.tokenHash, hashToken(token)),
        eq(schema.magicLinks.purpose, "staff"),
        isNull(schema.magicLinks.usedAt),
        gt(schema.magicLinks.expiresAt, new Date()),
      ),
    )
    .returning({ email: schema.magicLinks.email });
  if (!link) redirect("/login?error=expired");

  const email = link.email;
  let [user] = await db()
    .select()
    .from(schema.users)
    .where(sql`lower(${schema.users.email}) = ${email}`)
    .limit(1);

  if (!user) {
    if (!parseAdminEmails(process.env.ADMIN_EMAILS).includes(email)) redirect("/login?error=expired");
    [user] = await db().insert(schema.users).values({ email, role: "admin" }).returning();
    await db().insert(schema.activity).values({
      action: "staff.bootstrap_admin",
      actorLabel: "system",
      actorUserId: user.id,
      details: { email },
    });
  }
  if (!user.active || user.role === "customer") redirect("/login?error=expired");

  await db().update(schema.users).set({ lastSignInAt: new Date() }).where(eq(schema.users.id, user.id));
  await createSession(user.id);
  redirect("/");
}

export async function signOut(): Promise<void> {
  await destroySession();
  redirect("/login");
}
