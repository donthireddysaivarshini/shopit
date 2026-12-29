import type { ReactNode } from "react";
import { AccountNav } from "@/components/storefront/account-nav";
import { getAuthenticatedShopper } from "@/lib/shopper-auth";
import { getStoreByParam } from "@/lib/store-resolution";
import { storefrontPath } from "@/lib/storefront-url";

export default async function AccountLayout({ children, params }: { children: ReactNode; params: Promise<{ subdomain: string }> }) {
  const { subdomain } = await params;
  const store = await getStoreByParam(subdomain);
  const shopper = store && (await getAuthenticatedShopper(store.id));
  // Each page sends visitors to the sign-in page itself, because only the page knows where to return to.
  if (!shopper) return children;
  const to = (path: string) => storefrontPath(subdomain, path);
  return (
    <div className="grid gap-8 md:grid-cols-[12rem_1fr] md:gap-12">
      <div className="min-w-0">
        <p className="mb-3 px-3 text-sm opacity-75">Hello{shopper.firstName && `, ${shopper.firstName}`}</p>
        <AccountNav
          param={subdomain}
          items={[{ href: to("/account"), label: "Overview", exact: true }, { href: to("/account/orders"), label: "Orders" }, { href: to("/account/addresses"), label: "Addresses" }, { href: to("/account/profile"), label: "My details" }, { href: to("/wishlist"), label: "Wishlist" }]}
        />
      </div>
      <div className="min-w-0">{children}</div>
    </div>
  );
}
