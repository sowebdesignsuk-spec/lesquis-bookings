import "server-only";
import Stripe from "stripe";

/**
 * Stripe client, or null when Stripe isn't connected yet (STRIPE_SECRET_KEY missing).
 * Use test keys (sk_test_…) on preview deployments and live keys only in production.
 */
let client: Stripe | null | undefined;

export function getStripe(): Stripe | null {
  if (client === undefined) {
    const key = process.env.STRIPE_SECRET_KEY;
    client = key
      ? new Stripe(key, {
          appInfo: { name: "Les Quis Bookings" },
          // Fail fast rather than leave a customer waiting if Stripe is unreachable.
          timeout: 20_000,
          maxNetworkRetries: 1,
        })
      : null;
  }
  return client;
}

export function stripeMode(): "live" | "test" | "off" {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) return "off";
  return key.startsWith("sk_live_") || key.startsWith("rk_live_") ? "live" : "test";
}

/** Public base URL of this app, for links in emails and Stripe redirects. */
export function appUrl(): string {
  if (process.env.APP_URL) return process.env.APP_URL.replace(/\/$/, "");
  if (process.env.VERCEL_ENV === "production" && process.env.VERCEL_PROJECT_PRODUCTION_URL)
    return `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`;
  if (process.env.VERCEL_BRANCH_URL) return `https://${process.env.VERCEL_BRANCH_URL}`;
  if (process.env.VERCEL_URL) return `https://${process.env.VERCEL_URL}`;
  return "http://localhost:3000";
}
