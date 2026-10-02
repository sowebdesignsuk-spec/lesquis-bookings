import { createHash, randomBytes } from "node:crypto";

/** A URL-safe random token (256 bits). Only its hash is ever stored. */
export function generateToken(): string {
  return randomBytes(32).toString("base64url");
}

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function normaliseEmail(email: string): string {
  return email.trim().toLowerCase();
}

/** ADMIN_EMAILS="a@x.com, b@y.com" → ["a@x.com", "b@y.com"] */
export function parseAdminEmails(value: string | undefined): string[] {
  if (!value) return [];
  return value
    .split(/[,;\s]+/)
    .map(normaliseEmail)
    .filter((e) => e.includes("@"));
}

export const MAGIC_LINK_MINUTES = 15;
export const SESSION_DAYS = 30;
/** Maximum sign-in emails per address within MAGIC_LINK_MINUTES. */
export const MAGIC_LINK_RATE_LIMIT = 3;
export { SESSION_COOKIE } from "./constants";
