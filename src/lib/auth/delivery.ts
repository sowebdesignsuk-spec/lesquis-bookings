/**
 * How sign-in links reach the user.
 *
 * - With RESEND_API_KEY: always by email.
 * - Without it, on local development or Vercel *preview* deployments only, the link
 *   is shown on screen. Previews are protected by Vercel Authentication, so only
 *   members of the Vercel team can open them.
 * - Production never shows links on screen: email must be configured.
 */
export type LinkDelivery = "email" | "screen" | "unavailable";

export function linkDelivery(env: {
  RESEND_API_KEY?: string;
  VERCEL_ENV?: string;
  NODE_ENV?: string;
}): LinkDelivery {
  if (env.RESEND_API_KEY) return "email";
  if (env.VERCEL_ENV === "preview") return "screen";
  if (!env.VERCEL_ENV && env.NODE_ENV !== "production") return "screen";
  return "unavailable";
}
