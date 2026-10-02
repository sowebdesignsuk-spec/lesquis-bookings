import Link from "@/components/link";
import { db } from "@/db";
import { requireUser } from "@/lib/auth/session";
import { saveWooSettingsAction } from "@/lib/bait/actions";
import { countUnmatched, getWooSettings } from "@/lib/bait/service";
import { WORDPRESS_SNIPPET } from "@/lib/bait/snippet";
import { appUrl } from "@/lib/payments/stripe";
import { ActionForm } from "@/components/action-form";
import { Card, Notice, PageHeader } from "@/components/ui";

const code = "block w-full overflow-x-auto rounded-xl bg-canvas p-3 font-mono text-xs";

export default async function BaitSettingsPage() {
  await requireUser(["admin"]);
  const settings = await getWooSettings(db());
  const unmatched = settings ? await countUnmatched(db()) : 0;
  const url = `${appUrl()}/api/woocommerce/webhook`;
  return (
    <>
      <PageHeader
        title="Bait shop"
        intro={
          <>
            <Link href="/settings" className="text-brand underline">Settings</Link> / Bait shop
          </>
        }
        actions={
          <Link href="/bait" className="rounded-[var(--radius-pill)] border border-line bg-surface px-4 py-2 text-sm font-semibold hover:bg-canvas">
            Bait orders{unmatched ? ` (${unmatched} to match)` : ""}
          </Link>
        }
      />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_380px]">
        <div className="min-w-0 space-y-6">
          <Card>
            <h2 className="text-lg">1. Connection</h2>
            <ActionForm action={saveWooSettingsAction} submitLabel={settings ? "Save" : "Create secret"}>
              {settings ? (
                <div className="space-y-3 text-sm">
                  <div>
                    <p className="font-semibold">Delivery URL</p>
                    <code className={code}>{url}</code>
                  </div>
                  <div>
                    <p className="font-semibold">Secret</p>
                    <code className={code}>{settings.secret}</code>
                  </div>
                  <label className="flex items-center gap-2">
                    <input type="checkbox" name="enabled" defaultChecked={settings.enabled} className="size-4 accent-[var(--lq-blue)]" />
                    <span className="font-semibold">Receive bait orders</span>
                  </label>
                  <label className="flex items-center gap-2 text-muted">
                    <input type="checkbox" name="regenerate" className="size-4" />
                    Make a new secret (then update it in WooCommerce)
                  </label>
                </div>
              ) : (
                <>
                  <p className="text-sm text-muted">Creates the secret WooCommerce uses to sign each order, so nobody else can send fake orders.</p>
                  <input type="hidden" name="enabled" value="on" />
                </>
              )}
            </ActionForm>
          </Card>

          <Card>
            <h2 className="text-lg">2. Add the webhook in WooCommerce</h2>
            <ol className="mt-2 list-decimal space-y-1.5 pl-5 text-sm">
              <li>In WordPress, go to <strong>WooCommerce → Settings → Advanced → Webhooks</strong> and click <strong>Add webhook</strong>.</li>
              <li>Name: <em>Les Quis Bookings</em>. Status: <strong>Active</strong>. Topic: <strong>Order created</strong>.</li>
              <li>Delivery URL and Secret: copy them from step 1. API version: <strong>WP REST API Integration v3</strong>. Save.</li>
              <li>Add a second webhook the same way with Topic <strong>Order updated</strong>, so status changes (paid, cancelled, refunded) come through too.</li>
            </ol>
          </Card>

          <Card>
            <h2 className="text-lg">3. Ask for the booking reference at checkout</h2>
            <p className="mt-1 text-sm text-muted">
              Optional but recommended. Without it, orders are still matched by the customer&apos;s email address, or by a reference
              in the order note. Add this with the <strong>Code Snippets</strong> plugin (&ldquo;Run snippet everywhere&rdquo;).
            </p>
            <pre className={`${code} mt-3 max-h-96 whitespace-pre`}>{WORDPRESS_SNIPPET}</pre>
          </Card>
        </div>
        <Card className="h-fit">
          <h2 className="text-base">How orders are matched</h2>
          <ol className="mt-2 list-decimal space-y-1.5 pl-5 text-sm">
            <li>The booking reference typed at checkout.</li>
            <li>A booking reference anywhere in the order note.</li>
            <li>The customer&apos;s email, against their next booking (arriving up to a week before the order or later).</li>
          </ol>
          <p className="mt-3 text-sm">
            Anything else waits under <Link href="/bait" className="font-semibold text-brand underline">Bait orders → Needs matching</Link>.
            Matched orders show on the booking and on the week&apos;s bait prep list.
          </p>
          {!settings && (
            <div className="mt-3">
              <Notice>Not connected yet.</Notice>
            </div>
          )}
        </Card>
      </div>
    </>
  );
}
