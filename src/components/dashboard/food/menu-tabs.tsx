"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

export function MenuTabs({ storeId }: { storeId: string }) {
  const pathname = usePathname();
  const base = `/dashboard/stores/${storeId}/menu`;
  return (
    <nav aria-label="Menu" className="flex gap-1 border-b border-neutral-200">
      {[["Dishes", base], ["Choices and extras", `${base}/choices`], ["Ordering", `${base}/ordering`]].map(([label, href]) => (
        <Link key={href} href={href} aria-current={pathname === href ? "page" : undefined} className={`flex min-h-11 items-center border-b-2 px-3 text-sm font-medium ${pathname === href ? "border-neutral-950" : "border-transparent text-neutral-600"}`}>{label}</Link>
      ))}
    </nav>
  );
}
