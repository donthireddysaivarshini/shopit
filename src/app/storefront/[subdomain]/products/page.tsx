import type { Metadata } from "next";
import { ThemeListing, listingMetadata, requireSectionedStore } from "@/components/storefront/theme-listing";
import type { SearchParams } from "@/lib/catalog/listing";
import { storefrontPath } from "@/lib/storefront-url";

type Props = { params: Promise<{ subdomain: string }>; searchParams: Promise<SearchParams> };

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  return listingMetadata({ title: "All products", path: "/products", params: await searchParams });
}

export default async function AllProductsPage({ params, searchParams }: Props) {
  const { subdomain } = await params;
  const store = await requireSectionedStore(subdomain);
  const path = storefrontPath(subdomain, "/products");
  return (
    <ThemeListing
      store={store} param={subdomain} params={await searchParams} base={{ kind: "all" }} path={path} heading="All products"
      crumbs={[{ name: "Home", href: storefrontPath(subdomain) }, { name: "All products", href: path }]} emptyText="No products here yet."
    />
  );
}
