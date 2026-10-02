import { StagingBanner } from "@/components/staging-banner";
import Link from "@/components/link";
import type { Metadata } from "next";
import { getPortalCustomer } from "@/lib/portal/session";
import { signOutPortal } from "@/lib/portal/actions";

export const metadata: Metadata = { title: "My booking · Les Quis", robots: { index: false, follow: false } };

/** Customer-facing shell: simple, branded, phone-first. */
export default async function PortalLayout({ children }: LayoutProps<"/my">) {
  const customer = await getPortalCustomer();
  return (
    <div className="flex min-h-full flex-1 flex-col">
      <StagingBanner />
      <header className="bg-brand text-white">
        <div className="mx-auto flex max-w-3xl items-center justify-between gap-4 px-4 py-3">
          <Link href="/my" className="font-[family-name:var(--font-display)] text-xl font-extrabold">
            Les Quis <span className="font-semibold opacity-80">· My booking</span>
          </Link>
          {customer && (
            <form action={signOutPortal}>
              <button className="rounded-lg px-3 py-1.5 text-sm font-semibold hover:bg-white/15">Sign out</button>
            </form>
          )}
        </div>
      </header>
      <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-8">{children}</main>
      <footer className="pb-8 text-center text-sm text-muted">
        Questions? Call <a href="tel:+447711594854" className="font-semibold text-brand">+44 (0)7711 594854</a> ·{" "}
        <a href="https://www.lesquis.com/" className="text-brand underline">lesquis.com</a>
      </footer>
    </div>
  );
}
