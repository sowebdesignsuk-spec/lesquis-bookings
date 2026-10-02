import { StagingBanner } from "@/components/staging-banner";
import Link from "next/link";
import { signOut } from "@/lib/auth/actions";
import { requireUser, ROLE_LABELS } from "@/lib/auth/session";
import { NavLinks, type NavItem } from "@/components/nav-links";

export default async function StaffLayout({ children }: LayoutProps<"/">) {
  const user = await requireUser();
  const items: NavItem[] = [
    { href: "/", label: "Today" },
    { href: "/weeks", label: "Week board" },
    ...(user.role !== "bailiff" ? [{ href: "/enquiries", label: "Enquiries" }] : []),
    { href: "/bookings", label: "Bookings" },
    { href: "/bait", label: "Bait" },
    ...(user.role !== "bailiff" ? [{ href: "/reports", label: "Reports" }] : []),
    ...(user.role === "admin" ? [{ href: "/settings", label: "Settings" }] : []),
  ];

  return (
    <div className="flex min-h-full flex-1 flex-col">
      <StagingBanner />
      <header className="border-b border-line bg-surface">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3">
          <Link href="/" className="font-[family-name:var(--font-display)] text-lg font-extrabold">
            <span className="text-accent">Les</span>
            <span className="text-brand">Quis</span> <span className="text-ink">Bookings</span>
          </Link>
          <div className="order-3 w-full sm:order-none sm:w-auto sm:flex-1">
            <NavLinks items={items} />
          </div>
          <div className="ml-auto flex items-center gap-3 text-sm">
            <span className="hidden text-right leading-tight md:block">
              <span className="block font-semibold">{user.name || user.email}</span>
              <span className="text-xs text-muted">{ROLE_LABELS[user.role]}</span>
            </span>
            <form action={signOut}>
              <button className="rounded-lg px-3 py-2 font-semibold text-muted hover:bg-canvas hover:text-ink">
                Sign out
              </button>
            </form>
          </div>
        </div>
      </header>
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8">{children}</main>
    </div>
  );
}
