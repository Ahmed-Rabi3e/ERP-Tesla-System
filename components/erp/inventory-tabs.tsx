"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

export type InventoryTab = { href: string; label: string };

/** Section navigation; the server decides which tabs the user may see. */
export function InventoryTabs({ tabs }: { tabs: InventoryTab[] }) {
  const pathname = usePathname();
  return (
    <nav aria-label="Inventory" className="mb-6 flex gap-1 overflow-x-auto border-b">
      {tabs.map((tab) => {
        const active =
          tab.href === "/inventory" ? pathname === "/inventory" : pathname.startsWith(tab.href);
        return (
          <Link
            key={tab.href}
            href={tab.href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "-mb-px whitespace-nowrap border-b-2 px-3 py-2 text-sm transition-colors",
              active
                ? "border-primary font-medium text-foreground"
                : "border-transparent text-muted-foreground hover:text-foreground"
            )}
          >
            {tab.label}
          </Link>
        );
      })}
    </nav>
  );
}
