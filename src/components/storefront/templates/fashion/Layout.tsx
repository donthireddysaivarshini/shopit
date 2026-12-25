import Link from "next/link";
import { CartLink } from "@/components/storefront/cart-link";
import { WishlistLink } from "@/components/storefront/wishlist-link";
import { AccountLink } from "@/components/storefront/account-link";
import type { TemplateLayoutProps } from "@/lib/storefront-types";

export function FashionLayout({ store, subdomainParam, children }: TemplateLayoutProps) {
  return (
    <div className="min-h-screen bg-[#f7f5f2] font-serif text-neutral-900">
      <header className="border-b border-neutral-900/10">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-8 py-8">
          <Link
            href={`/storefront/${subdomainParam}`}
            className="text-2xl font-light uppercase tracking-[0.3em] transition-opacity duration-(--duration-fast) hover:opacity-60"
          >
            {store.name}
          </Link>
          <div className="flex items-center gap-6 font-sans text-xs uppercase tracking-widest">
            <AccountLink storeId={store.id} subdomainParam={subdomainParam} />
            <WishlistLink storeId={store.id} subdomainParam={subdomainParam} />
            <CartLink storeId={store.id} subdomainParam={subdomainParam} />
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-8 py-14">{children}</main>
      <footer className="border-t border-neutral-900/10 py-10 text-center font-sans text-xs uppercase tracking-widest text-neutral-400">
        Powered by Shopit · {store.name}
      </footer>
    </div>
  );
}
