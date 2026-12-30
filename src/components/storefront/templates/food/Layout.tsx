import Link from "next/link";
import { CartLink } from "@/components/storefront/cart-link";
import { WishlistLink } from "@/components/storefront/wishlist-link";
import { AccountLink } from "@/components/storefront/account-link";
import { storefrontPath } from "@/lib/storefront-url";
import type { TemplateLayoutProps } from "@/lib/storefront-types";

export function FoodLayout({ store, subdomainParam, children }: TemplateLayoutProps) {
  return (
    <div className="min-h-screen bg-[#fffaf3] font-sans text-neutral-900">
      <header className="sticky top-0 z-10 bg-linear-to-r from-amber-500 to-orange-500 text-white shadow-lift">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-6 py-4">
          <Link
            href={storefrontPath(subdomainParam, "/")}
            className="text-xl font-extrabold transition-opacity duration-(--duration-fast) hover:opacity-85"
          >
            🍽️ {store.name}
          </Link>
          <div className="flex items-center gap-5 text-sm font-semibold">
            <AccountLink storeId={store.id} subdomainParam={subdomainParam} />
            <WishlistLink storeId={store.id} subdomainParam={subdomainParam} />
            <CartLink storeId={store.id} subdomainParam={subdomainParam} />
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-5xl px-6 py-10">{children}</main>
      <footer className="mt-16 border-t border-amber-200 py-8 text-center text-xs text-neutral-700">
        Powered by Shopit · {store.name}
      </footer>
    </div>
  );
}
