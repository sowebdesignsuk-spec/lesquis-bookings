import Link from "@/components/link";
import { headers } from "next/headers";
import { requireUser } from "@/lib/auth/session";
import { seasonsList } from "@/lib/queries";
import { Card, Notice, PageHeader } from "@/components/ui";

export default async function WebsiteSettingsPage() {
  await requireUser(["admin"]);
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "";
  const origin = `${host.startsWith("localhost") ? "http" : "https"}://${host}`;
  const seasons = await seasonsList();
  const live = seasons.filter((s) => s.publicBookingOpen);
  const isPreview = process.env.VERCEL_ENV === "preview";
  const snippet = `<div id="lesquis-booking"></div>\n<script src="${origin}/embed.js" async></script>`;

  return (
    <>
      <PageHeader
        title="Website widget"
        intro={
          <>
            <Link href="/settings" className="text-brand underline">Settings</Link> / Website widget
          </>
        }
        actions={
          <a href="/widget" target="_blank" rel="noopener" className="rounded-[var(--radius-pill)] bg-brand px-4 py-2 text-sm font-semibold text-white hover:bg-brand-dark">
            Open the widget
          </a>
        }
      />

      <div className="space-y-6">
        {live.length === 0 ? (
          <Notice tone="error">
            No season is showing on the website yet, so the widget will say dates aren&apos;t open. Tick{" "}
            <strong>Show this season on the website widget</strong> on a season in{" "}
            <Link href="/settings/seasons" className="font-semibold underline">Seasons & weeks</Link> when its weeks and prices
            are confirmed.
          </Notice>
        ) : (
          <Notice tone="ok">Showing on the website: {live.map((s) => s.year).join(", ")}.</Notice>
        )}

        <Card>
          <h2 className="text-lg">Add it to lesquis.com</h2>
          <ol className="mt-3 list-decimal space-y-2 pl-5 text-sm">
            <li>In WordPress, edit the <strong>Booking Enquiries</strong> page with Elementor.</li>
            <li>Drag an <strong>HTML</strong> widget where the booking form should appear (it can replace the current form).</li>
            <li>Paste the code below into it, then update the page.</li>
          </ol>
          <pre className="mt-4 overflow-x-auto rounded-xl bg-ink p-4 text-sm text-white">
            <code>{snippet}</code>
          </pre>
          {isPreview && (
            <p className="mt-3 text-sm text-accent">
              This is a preview deployment, so this code points at a preview address. Use the code from the live app (after
              merging) on the real website.
            </p>
          )}
          <p className="mt-3 text-sm text-muted">
            The widget only shows whether each Saturday is bookable for the visitor&apos;s party, never how many places are left.
            Enquiries arrive in <Link href="/enquiries" className="text-brand underline">Enquiries</Link> with the source
            &quot;website&quot;. Full weeks offer a waitlist instead.
          </p>
        </Card>

        <Card>
          <h2 className="text-lg">Allowed websites</h2>
          <p className="mt-2 text-sm">
            For security, the widget can only be embedded on: <strong>{(process.env.WIDGET_FRAME_ANCESTORS || "https://www.lesquis.com https://lesquis.com").split(/\s+/).join(", ")}</strong>.
          </p>
          <p className="mt-2 text-sm text-muted">
            To try it on a staging site first, add that address to the <code>WIDGET_FRAME_ANCESTORS</code> environment variable
            in Vercel (separate addresses with spaces) and redeploy.
          </p>
        </Card>
      </div>
    </>
  );
}
