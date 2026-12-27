import Link from "next/link";
import { CartLink } from "@/components/storefront/cart-link";
import { WishlistLink } from "@/components/storefront/wishlist-link";
import { AccountLink } from "@/components/storefront/account-link";
import { storefrontPath } from "@/lib/storefront-url";
import type { TemplateLayoutProps } from "@/lib/storefront-types";

export function MinimalLayout({ store, subdomainParam, children }: TemplateLayoutProps) {
  return (
    <div className="min-h-screen bg-white font-sans text-neutral-900">
      <header className="sticky top-0 z-10 border-b border-neutral-100 bg-white/80 backdrop-blur">
        <div className="mx-auto flex max-w-4xl items-center justify-between px-6 py-5">
          <Link
            href={storefrontPath(subdomainParam, "/")}
            className="text-lg font-semibold tracking-tight transition-opacity duration-(--duration-fast) hover:opacity-70"
          >
            {store.name}
          </Link>
          <div className="flex items-center gap-5">
            <AccountLink storeId={store.id} subdomainParam={subdomainParam} />
            <WishlistLink storeId={store.id} subdomainParam={subdomainParam} />
            <CartLink storeId={store.id} subdomainParam={subdomainParam} />
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-4xl px-6 py-10">{children}</main>
      <footer className="mt-20 border-t border-neutral-100 py-8 text-center text-xs text-neutral-400">
        Powered by Shopit · {store.name}
      </footer>
    </div>
  );
}
