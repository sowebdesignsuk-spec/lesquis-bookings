import { confirmPortalSignIn } from "@/lib/portal/actions";
import { Button, Card } from "@/components/ui";

/** Emailed links land here; signing in needs a click so email scanners can't use the link up. */
export default async function PortalVerifyPage({ searchParams }: PageProps<"/my/verify">) {
  const { token } = await searchParams;
  return (
    <Card className="mx-auto max-w-md p-8 text-center">
      <h1 className="text-2xl">Welcome back</h1>
      {typeof token === "string" && token ? (
        <form action={confirmPortalSignIn} className="mt-6">
          <input type="hidden" name="token" value={token} />
          <Button type="submit" className="w-full">
            View my booking
          </Button>
        </form>
      ) : (
        <p className="mt-3 text-sm text-muted">
          This link is incomplete. <a href="/my/login" className="text-brand underline">Request a new one</a>.
        </p>
      )}
    </Card>
  );
}
