import { StagingBanner } from "@/components/staging-banner";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import Link from "next/link";
import { db, schema } from "@/db";
import { signOut } from "@/lib/auth/actions";
import { requireUser, ROLE_LABELS } from "@/lib/auth/session";
import { NavLinks, type NavItem } from "@/components/nav-links";

export default async function StaffLayout({ children }: LayoutProps<"/">) {
  const user = await requireUser();
  const office = user.role !== "bailiff";
  // Small count on Enquiries so new ones are never missed.
  const [{ n: newEnquiries }] = office
    ? await db()
        .select({ n: sql<number>`count(*)::int` })
        .from(schema.enquiries)
        .where(and(eq(schema.enquiries.status, "new"), isNull(schema.enquiries.assignedToUserId)))
    : [{ n: 0 }];
  const [{ n: unmatchedBait }] = office
    ? await db()
        .select({ n: sql<number>`count(*)::int` })
        .from(schema.baitOrders)
        .where(and(isNull(schema.baitOrders.bookingId), inArray(schema.baitOrders.status, ["processing", "completed", "on-hold"])))
    : [{ n: 0 }];

  const items: NavItem[] = [
    { href: "/", label: "Today", icon: "today" },
    { href: "/weeks", label: "Week board", icon: "weeks" },
    ...(office ? [{ href: "/enquiries", label: "Enquiries", icon: "enquiries" as const, badge: newEnquiries }] : []),
    { href: "/bookings", label: "Bookings", icon: "bookings" },
    ...(office ? [{ href: "/customers", label: "Customers", icon: "customers" as const }] : []),
    { href: "/bait", label: "Bait", icon: "bait", badge: unmatchedBait },
    ...(office ? [{ href: "/reports", label: "Reports", icon: "reports" as const }] : []),
    ...(user.role === "admin" ? [{ href: "/settings", label: "Settings", icon: "settings" as const }] : []),
  ];
  const who = user.name || user.email;
  const initials = (user.name ?? user.email)
    .split(/[\s@.]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join("");

  return (
    <div className="flex min-h-full flex-1 flex-col">
      <StagingBanner />
      <header className="sticky top-0 z-30 bg-gradient-to-r from-[var(--lq-blue-dark)] to-[var(--lq-blue)] text-white shadow-md print:static print:shadow-none">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center gap-x-5 gap-y-2 px-4 py-2.5 sm:px-6 lg:flex-nowrap lg:px-8">
          <Link href="/" className="flex items-center gap-2 font-[family-name:var(--font-display)] text-xl font-extrabold tracking-tight">
            <span className="grid size-8 place-items-center rounded-lg bg-white text-sm text-brand shadow-sm">LQ</span>
            <span>
              Les Quis <span className="font-semibold text-white/75">Bookings</span>
            </span>
          </Link>
          <div className="order-3 w-full min-w-0 lg:order-none lg:w-auto lg:flex-1">
            <NavLinks items={items} />
          </div>
          <div className="ml-auto flex shrink-0 items-center gap-2 text-sm">
            <span className="flex items-center gap-2" title={`${who} · ${ROLE_LABELS[user.role]}`}>
              <span className="grid size-8 place-items-center rounded-full bg-white/20 text-xs font-bold">{initials}</span>
              <span className="hidden leading-tight 2xl:block">
                <span className="block max-w-48 truncate font-semibold">{who}</span>
                <span className="text-xs text-white/70">{ROLE_LABELS[user.role]}</span>
              </span>
            </span>
            <form action={signOut}>
              <button className="rounded-full border border-white/40 px-3.5 py-1.5 font-semibold text-white hover:bg-white/15">Sign out</button>
            </form>
          </div>
        </div>
      </header>
      <main className="mx-auto w-full max-w-[1440px] flex-1 px-4 py-8 sm:px-6 lg:px-8">{children}</main>
    </div>
  );
}
