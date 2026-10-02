import Link from "@/components/link";
import { db } from "@/db";
import { requireUser } from "@/lib/auth/session";
import { getPaymentSettings } from "@/lib/payments/settings";
import { stripeMode } from "@/lib/payments/stripe";
import { savePaymentSettingsAction } from "@/lib/settings/actions";
import { ActionForm } from "@/components/action-form";
import { Card, Input, Label, Notice, PageHeader } from "@/components/ui";

export default async function PaymentSettingsPage() {
  await requireUser(["admin"]);
  const { bank, cardMode } = await getPaymentSettings(db());
  const stripe = stripeMode();

  return (
    <>
      <PageHeader
        title="Payments"
        intro={
          <>
            <Link href="/settings" className="text-brand underline">Settings</Link> / Payments
          </>
        }
      />

      {!bank && (
        <div className="mb-6">
          <Notice tone="error">
            No bank details yet, so customers can&apos;t pay by bank transfer online. Add them below.
          </Notice>
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
        <Card>
          <ActionForm action={savePaymentSettingsAction} submitLabel="Save payment settings">
            <h2 className="text-lg">Bank details for transfers</h2>
            <p className="-mt-2 text-sm text-muted">Shown to customers on their payment page and in payment emails.</p>
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="block sm:col-span-2">
                <Label>Account name</Label>
                <Input name="accountName" defaultValue={bank?.accountName ?? ""} placeholder="e.g. Les Quis Ltd" required />
              </label>
              <label className="block sm:col-span-2">
                <Label>Bank</Label>
                <Input name="bankName" defaultValue={bank?.bankName ?? ""} placeholder="e.g. Barclays" required />
              </label>
              <label className="block">
                <Label>Sort code</Label>
                <Input name="sortCode" defaultValue={bank?.sortCode ?? ""} placeholder="12-34-56" inputMode="numeric" required />
              </label>
              <label className="block">
                <Label>Account number</Label>
                <Input name="accountNumber" defaultValue={bank?.accountNumber ?? ""} placeholder="8 digits" inputMode="numeric" required />
              </label>
              <label className="block">
                <Label hint="optional, for payments from abroad">IBAN</Label>
                <Input name="iban" defaultValue={bank?.iban ?? ""} />
              </label>
              <label className="block">
                <Label hint="optional">BIC / SWIFT</Label>
                <Input name="bic" defaultValue={bank?.bic ?? ""} />
              </label>
              <label className="block sm:col-span-2">
                <Label hint="optional">Extra note for customers</Label>
                <Input name="note" defaultValue={bank?.note ?? ""} placeholder="e.g. Transfers usually reach us within 2 hours." />
              </label>
            </div>

            <hr className="border-line" />
            <h2 className="text-lg">Card payments</h2>
            <fieldset className="space-y-2 text-sm">
              {(
                [
                  ["deposits", "Deposits only", "Customers can pay the deposit by card; balances and full payments by bank transfer."],
                  ["all", "Deposits and balances", "Card is offered for every payment."],
                  ["off", "Off", "Bank transfer only."],
                ] as const
              ).map(([value, title, text]) => (
                <label key={value} className="flex items-start gap-3 rounded-xl border border-line p-3">
                  <input type="radio" name="cardMode" value={value} defaultChecked={cardMode === value} className="mt-1 accent-[var(--lq-blue)]" />
                  <span>
                    <span className="font-semibold">{title}</span>
                    <span className="block text-muted">{text}</span>
                  </span>
                </label>
              ))}
            </fieldset>
            {stripe === "off" && (
              <p className="text-sm text-muted">
                Stripe isn&apos;t connected yet, so card payments won&apos;t appear until it is — whatever is chosen here.
              </p>
            )}
          </ActionForm>
        </Card>

        <Card className="h-fit">
          <h2 className="text-base">The payment reference</h2>
          <p className="mt-2 text-sm">
            Customers are told to use their <strong>booking reference</strong> (for example <span className="font-mono font-bold">LQ27-AJSN</span>)
            as the payment reference, exactly as shown, with no other words. It&apos;s unique to each booking, so you can match
            every transfer on your bank statement.
          </p>
          <h2 className="mt-5 text-base">What happens next</h2>
          <ol className="mt-2 list-decimal space-y-1 pl-5 text-sm">
            <li>The customer pays and clicks &ldquo;I&apos;ve sent it&rdquo;.</li>
            <li>Their hold is extended by 48 hours while the money clears.</li>
            <li>It appears under <strong>Bank transfers to check</strong> on the Today screen.</li>
            <li>Once it&apos;s in your account, click <strong>Confirm received</strong> on the booking. The customer gets a receipt and the booking is confirmed.</li>
          </ol>
          <p className="mt-4 text-xs text-muted">
            Card payments: {stripe === "off" ? "Stripe not connected" : stripe === "test" ? "Stripe connected in test mode" : "Stripe connected (live)"}.
          </p>
        </Card>
      </div>
    </>
  );
}
