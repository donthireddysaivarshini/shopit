import type { Metadata } from "next";
import { FashionListing, listingMetadata, redirectOldSlug, requireSectionedStore } from "@/components/storefront/fashion-listing";
import { ListingBanner } from "@/components/storefront/listing-banner";
import { RichText } from "@/components/storefront/rich-text";
import type { SearchParams } from "@/lib/catalog/listing";
import { prisma } from "@/lib/db";
import { storefrontPath } from "@/lib/storefront-url";

type Props = { params: Promise<{ subdomain: string; slug: string }>; searchParams: Promise<SearchParams> };

const find = (storeId: string, slug: string) => prisma.collection.findFirst({ where: { storeId, slug, isActive: true } });

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const { subdomain, slug } = await params;
  const store = await requireSectionedStore(subdomain);
  const collection = await find(store.id, slug);
  if (!collection) return {};
  return listingMetadata({ title: collection.name, seoTitle: collection.seoTitle, description: collection.seoDescription || collection.description, path: `/collections/${slug}`, params: await searchParams });
}

export default async function CollectionPage({ params, searchParams }: Props) {
  const { subdomain, slug } = await params;
  const store = await requireSectionedStore(subdomain);
  const collection = (await find(store.id, slug)) ?? (await redirectOldSlug(store, subdomain, "COLLECTION", slug));
  const path = storefrontPath(subdomain, `/collections/${slug}`);
  return (
    <FashionListing
      store={store} param={subdomain} params={await searchParams} base={{ kind: "collection", id: collection.id }} path={path} heading={collection.name}
      crumbs={[{ name: "Home", href: storefrontPath(subdomain) }, { name: "Collections", href: storefrontPath(subdomain, "/collections") }, { name: collection.name, href: path }]}
      banner={<ListingBanner storeId={store.id} mediaId={collection.imageMediaId} />}
      description={collection.description && <RichText text={collection.description} className="mt-3 max-w-2xl space-y-3 text-(--c-muted)" />}
      emptyText="No products here yet."
    />
  );
}
