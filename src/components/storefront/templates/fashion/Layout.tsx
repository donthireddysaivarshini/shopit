import Link from "next/link";
import { CartLink } from "@/components/storefront/cart-link";
import { WishlistLink } from "@/components/storefront/wishlist-link";
import { AccountLink } from "@/components/storefront/account-link";
import type { TemplateLayoutProps } from "@/lib/storefront-types";
import { parseStoreTheme } from "@/lib/theme";
import { isSafeMediaUrl } from "@/lib/validation";
import { storefrontPath } from "@/lib/storefront-url";

export function FashionLayout({ store, subdomainParam, children }: TemplateLayoutProps) {
  const theme = parseStoreTheme(store.theme);
  const logoSrc = theme.logoUrl && isSafeMediaUrl(theme.logoUrl) ? theme.logoUrl : "";

  return (
    <div className="min-h-screen bg-white font-serif text-neutral-900">
      <header className="border-b" style={{ borderColor: "color-mix(in srgb, var(--store-primary) 20%, #e5e5e5)" }}>
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-5 sm:px-8 sm:py-7">
          <Link
            href={storefrontPath(subdomainParam, "/")}
            className="flex items-center gap-3 text-lg font-light uppercase tracking-[0.22em] transition-opacity duration-(--duration-fast) hover:opacity-70 sm:text-2xl sm:tracking-[0.3em]"
            style={{ color: "var(--store-primary)" }}
          >
            {logoSrc && (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={logoSrc}
                alt={store.name}
                className="h-8 w-8 object-contain sm:h-10 sm:w-10"
              />
            )}
            <span>{store.name}</span>
          </Link>
          <div className="flex items-center gap-3 font-sans text-[11px] uppercase tracking-widest sm:gap-6 sm:text-xs">
            <AccountLink storeId={store.id} subdomainParam={subdomainParam} />
            <WishlistLink storeId={store.id} subdomainParam={subdomainParam} />
            <CartLink storeId={store.id} subdomainParam={subdomainParam} />
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-8 sm:px-8 sm:py-14">{children}</main>
      <footer className="border-t border-neutral-200 py-8 text-center font-sans text-xs uppercase tracking-widest text-neutral-500 sm:py-10">
        Sold by {store.name}
      </footer>
    </div>
  );
}
