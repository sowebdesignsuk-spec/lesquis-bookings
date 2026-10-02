import { redirect } from "next/navigation";
import { requestPortalLinkAction } from "@/lib/portal/actions";
import { getPortalCustomer } from "@/lib/portal/session";
import { ActionForm } from "@/components/action-form";
import { Card, Input, Label, Notice } from "@/components/ui";

export default async function PortalLoginPage({ searchParams }: PageProps<"/my/login">) {
  if (await getPortalCustomer()) redirect("/my");
  const { error } = await searchParams;
  return (
    <Card className="mx-auto max-w-md p-8">
      <h1 className="text-2xl">View your booking</h1>
      <p className="mt-2 text-sm text-muted">
        Enter the email address you booked with and we&apos;ll send you a link. No password needed.
      </p>
      {error && (
        <div className="mt-4">
          <Notice tone="error">That link has expired or was already used. Request a new one below.</Notice>
        </div>
      )}
      <div className="mt-6">
        <ActionForm action={requestPortalLinkAction} submitLabel="Email me a link">
          <label className="block">
            <Label>Email address</Label>
            <Input name="email" type="email" autoComplete="email" required />
          </label>
        </ActionForm>
      </div>
    </Card>
  );
}
