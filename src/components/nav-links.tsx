"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cx } from "./ui";

export type NavIcon = "today" | "weeks" | "enquiries" | "bookings" | "customers" | "bait" | "reports" | "settings";

export interface NavItem {
  href: string;
  label: string;
  icon?: NavIcon;
  badge?: number;
  soon?: boolean;
}

const PATHS: Record<NavIcon, string> = {
  today: "M12 3v2m0 14v2M5.6 5.6l1.4 1.4m10 10 1.4 1.4M3 12h2m14 0h2M5.6 18.4 7 17m10-10 1.4-1.4M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z",
  weeks: "M7 3v3m10-3v3M4 9h16M5 5h14a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1Zm3 8h2m4 0h2m-8 4h2m4 0h2",
  enquiries: "M4 5h16a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H9l-4 3v-3H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1Zm4 5h8m-8 3h5",
  bookings: "M6 3h9l4 4v13a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1Zm9 0v4h4M8.5 13.5l2 2 4.5-4.5",
  customers: "M16 19v-1a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v1m17 0v-1a4 4 0 0 0-3-3.9M14 4.1a4 4 0 0 1 0 7.8M13.5 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z",
  bait: "M4 13c3-5 9-7 14-4l2-2v6l-2-2c-5 3-11 1-14-4Zm11-1h.01M4 13c2 3 5 5 9 5",
  reports: "M4 20h16M7 16v-5m5 5V8m5 8v-8",
  settings:
    "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm7.4-3a7.4 7.4 0 0 0-.1-1.2l2-1.6-2-3.4-2.4 1a7.5 7.5 0 0 0-2-1.2L14.5 3h-5L9 5.6a7.5 7.5 0 0 0-2 1.2l-2.4-1-2 3.4 2 1.6a7.4 7.4 0 0 0 0 2.4l-2 1.6 2 3.4 2.4-1a7.5 7.5 0 0 0 2 1.2l.5 2.6h5l.5-2.6a7.5 7.5 0 0 0 2-1.2l2.4 1 2-3.4-2-1.6c.1-.4.1-.8.1-1.2Z",
};

function Icon({ name }: { name: NavIcon }) {
  return (
    <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="shrink-0">
      <path d={PATHS[name]} />
    </svg>
  );
}

export function NavLinks({ items }: { items: NavItem[] }) {
  const path = usePathname();
  return (
    <nav className="-mx-1 flex gap-1 overflow-x-auto px-1 text-sm [scrollbar-width:none]">
      {items.map((item) => {
        const active = item.href === "/" ? path === "/" : path.startsWith(item.href);
        if (item.soon)
          return (
            <span key={item.href} className="whitespace-nowrap rounded-full px-3 py-2 text-white/50" title="Coming soon">
              {item.label}
            </span>
          );
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={active ? "page" : undefined}
            className={cx(
              "flex items-center gap-1.5 whitespace-nowrap rounded-full px-3.5 py-2 font-semibold transition",
              active ? "bg-white text-brand shadow-sm" : "text-white/85 hover:bg-white/15 hover:text-white",
            )}
          >
            {item.icon && <Icon name={item.icon} />}
            {item.label}
            {!!item.badge && (
              <span className={cx("ml-0.5 rounded-full px-1.5 text-xs font-bold tabular-nums", active ? "bg-accent text-white" : "bg-accent text-white")}>
                {item.badge}
              </span>
            )}
          </Link>
        );
      })}
    </nav>
  );
}
