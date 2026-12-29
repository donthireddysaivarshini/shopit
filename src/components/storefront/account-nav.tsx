"use client";

import clsx from "clsx";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { logoutShopperAction } from "@/lib/actions/shopper-auth-actions";

export function AccountNav({ param, items }: { param: string; items: { href: string; label: string; exact?: boolean }[] }) {
  const pathname = usePathname();
  // Inside the server the address has an internal prefix; compare the ends.
  const isHere = (href: string, exact?: boolean) => pathname.endsWith(href) || (!exact && pathname.includes(`${href}/`));
  const item = "inline-flex min-h-11 items-center whitespace-nowrap px-3 text-sm";
  return (
    <nav aria-label="Account" className="-mx-4 overflow-x-auto px-4 md:mx-0 md:px-0">
      <ul className="flex gap-1 md:flex-col">
        {items.map(({ href, label, exact }) => (
          <li key={href}>
            <Link href={href} aria-current={isHere(href, exact) ? "page" : undefined} className={clsx(item, isHere(href, exact) ? "font-semibold underline underline-offset-8" : "hover:underline")}>{label}</Link>
          </li>
        ))}
        <li>
          <form action={logoutShopperAction.bind(null, param)}><button type="submit" className={clsx(item, "hover:underline")}>Sign out</button></form>
        </li>
      </ul>
    </nav>
  );
}
