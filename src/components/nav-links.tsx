"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cx } from "./ui";

export interface NavItem {
  href: string;
  label: string;
  soon?: boolean;
}

export function NavLinks({ items }: { items: NavItem[] }) {
  const path = usePathname();
  return (
    <nav className="flex gap-1 overflow-x-auto text-sm">
      {items.map((item) => {
        const active = item.href === "/" ? path === "/" : path.startsWith(item.href);
        if (item.soon)
          return (
            <span key={item.href} className="whitespace-nowrap rounded-lg px-3 py-2 text-muted/70" title="Coming in Phase 2">
              {item.label}
            </span>
          );
        return (
          <Link
            key={item.href}
            href={item.href}
            className={cx(
              "whitespace-nowrap rounded-lg px-3 py-2 font-semibold transition",
              active ? "bg-brand/10 text-brand" : "text-ink hover:bg-canvas",
            )}
          >
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}
