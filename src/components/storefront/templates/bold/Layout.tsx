import Link from "next/link";
import { CartLink } from "@/components/storefront/cart-link";
import { WishlistLink } from "@/components/storefront/wishlist-link";
import { AccountLink } from "@/components/storefront/account-link";
import { storefrontPath } from "@/lib/storefront-url";
import type { TemplateLayoutProps } from "@/lib/storefront-types";

export function BoldLayout({ store, subdomainParam, children }: TemplateLayoutProps) {
  return (
    <div className="min-h-screen bg-neutral-950 font-sans text-white">
      <header className="sticky top-0 z-10 border-b border-white/10 bg-neutral-950/90 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-5">
          <Link
            href={storefrontPath(subdomainParam, "/")}
            className="text-xl font-black uppercase tracking-wide transition-opacity duration-(--duration-fast) hover:opacity-70"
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
      <main className="mx-auto max-w-6xl px-6 py-12">{children}</main>
      <footer className="border-t border-white/10 py-8 text-center text-xs text-white/75">
        Powered by Shopit · {store.name}
      </footer>
    </div>
  );
}
