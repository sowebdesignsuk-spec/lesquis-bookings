import type { Metadata } from "next";
import { confirmSignIn } from "@/lib/auth/actions";
import { Button, Card } from "@/components/ui";

export const metadata: Metadata = { title: "Sign in · Les Quis Bookings" };

/**
 * The emailed link lands here. Signing in needs a click (a POST) so that
 * email security scanners which "visit" links don't use the token up.
 */
export default async function VerifyPage({ searchParams }: PageProps<"/auth/verify">) {
  const { token } = await searchParams;
  return (
    <main className="flex flex-1 items-center justify-center p-6">
      <Card className="w-full max-w-md p-8 text-center">
        <p className="text-sm font-semibold uppercase tracking-wide text-accent">Les Quis</p>
        <h1 className="mt-1 text-2xl">Sign in to Les Quis Bookings</h1>
        {typeof token === "string" && token ? (
          <form action={confirmSignIn} className="mt-6">
            <input type="hidden" name="token" value={token} />
            <Button type="submit" className="w-full">
              Sign in
            </Button>
          </form>
        ) : (
          <p className="mt-4 text-sm text-muted">
            This link is incomplete. <a className="text-brand underline" href="/login">Request a new one</a>.
          </p>
        )}
      </Card>
    </main>
  );
}
