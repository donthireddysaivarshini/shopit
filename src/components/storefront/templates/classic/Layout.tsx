import Link from "next/link";
import { CartLink } from "@/components/storefront/cart-link";
import { WishlistLink } from "@/components/storefront/wishlist-link";
import { AccountLink } from "@/components/storefront/account-link";
import { storefrontPath } from "@/lib/storefront-url";
import type { TemplateLayoutProps } from "@/lib/storefront-types";

export function ClassicLayout({ store, subdomainParam, children }: TemplateLayoutProps) {
  return (
    <div className="min-h-screen bg-[#faf8f5] font-serif text-neutral-900">
      <header
        style={{ background: "var(--store-secondary)" }}
        className="sticky top-0 z-10 text-white shadow-lift"
      >
        <div className="mx-auto flex max-w-5xl items-center justify-between px-6 py-4">
          <Link
            href={storefrontPath(subdomainParam, "/")}
            className="text-xl font-bold tracking-wide transition-opacity duration-(--duration-fast) hover:opacity-80"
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
      <main className="mx-auto max-w-5xl px-6 py-10">{children}</main>
      <footer
        className="mt-16 py-8 text-center text-xs"
        style={{ background: "var(--store-secondary)", color: "white" }}
      >
        &copy; {new Date().getFullYear()} {store.name} · Powered by Shopit
      </footer>
    </div>
  );
}
