import "server-only";
import { and, eq, gt } from "drizzle-orm";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { db, schema } from "@/db";
import { generateToken, hashToken } from "@/lib/auth/tokens";
import { PORTAL_COOKIE } from "@/lib/portal-constants";

/** Customers stay signed in for 30 days on their device. */
const PORTAL_SESSION_DAYS = 30;

export interface PortalCustomer {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
}

export async function createPortalSession(customerId: string) {
  const token = generateToken();
  const expiresAt = new Date(Date.now() + PORTAL_SESSION_DAYS * 86_400_000);
  await db().insert(schema.portalSessions).values({ id: hashToken(token), customerId, expiresAt });
  (await cookies()).set(PORTAL_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    expires: expiresAt,
  });
}

export const getPortalCustomer = cache(async (): Promise<PortalCustomer | null> => {
  const token = (await cookies()).get(PORTAL_COOKIE)?.value;
  if (!token) return null;
  const [row] = await db()
    .select({
      id: schema.customers.id,
      email: schema.customers.email,
      firstName: schema.customers.firstName,
      lastName: schema.customers.lastName,
    })
    .from(schema.portalSessions)
    .innerJoin(schema.customers, eq(schema.portalSessions.customerId, schema.customers.id))
    .where(and(eq(schema.portalSessions.id, hashToken(token)), gt(schema.portalSessions.expiresAt, new Date())));
  return row ?? null;
});

export async function requireCustomer(): Promise<PortalCustomer> {
  const c = await getPortalCustomer();
  if (!c) redirect("/my/login");
  return c;
}

export async function destroyPortalSession() {
  const store = await cookies();
  const token = store.get(PORTAL_COOKIE)?.value;
  if (token) await db().delete(schema.portalSessions).where(eq(schema.portalSessions.id, hashToken(token)));
  store.delete(PORTAL_COOKIE);
}
