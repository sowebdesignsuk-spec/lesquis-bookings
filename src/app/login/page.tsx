import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/session";
import { Card, Notice } from "@/components/ui";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Sign in · Les Quis Bookings" };

const ERRORS: Record<string, string> = {
  expired: "That sign-in link has expired or was already used. Request a new one below.",
  invalid: "That sign-in link isn't valid. Request a new one below.",
};

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  if (await getCurrentUser()) redirect("/");
  const { error } = await searchParams;
  const errorMessage = typeof error === "string" ? ERRORS[error] : undefined;

  return (
    <main className="flex flex-1 items-center justify-center p-6">
      <Card className="w-full max-w-md p-8">
        <p className="text-sm font-semibold uppercase tracking-wide text-accent">Les Quis</p>
        <h1 className="mt-1 text-2xl">Staff sign in</h1>
        <p className="mt-2 text-sm text-muted">Enter your email address and we&apos;ll send you a one-time sign-in link.</p>
        {errorMessage && (
          <div className="mt-4">
            <Notice tone="error">{errorMessage}</Notice>
          </div>
        )}
        <LoginForm />
      </Card>
    </main>
  );
}
