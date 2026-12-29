import type { Metadata } from "next";
import Link from "next/link";
import { FashionListing, listingMetadata, redirectOldSlug, requireSectionedStore } from "@/components/storefront/fashion-listing";
import { ListingBanner } from "@/components/storefront/listing-banner";
import { RichText } from "@/components/storefront/rich-text";
import type { SearchParams } from "@/lib/catalog/listing";
import { prisma } from "@/lib/db";
import { storefrontPath } from "@/lib/storefront-url";

type Props = { params: Promise<{ subdomain: string; slug: string }>; searchParams: Promise<SearchParams> };

/** A hidden category, or one below a hidden category, has no page (SF-PLP-02). */
const find = (storeId: string, slug: string) =>
  prisma.category.findFirst({
    where: { storeId, slug, isVisible: true, OR: [{ parentId: null }, { parent: { isVisible: true } }] },
    include: { parent: true, children: { where: { isVisible: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }] } },
  });

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const { subdomain, slug } = await params;
  const store = await requireSectionedStore(subdomain);
  const category = await find(store.id, slug);
  if (!category) return {};
  return listingMetadata({ title: category.name, seoTitle: category.seoTitle, description: category.seoDescription || category.description, path: `/category/${slug}`, params: await searchParams });
}

export default async function CategoryPage({ params, searchParams }: Props) {
  const { subdomain, slug } = await params;
  const store = await requireSectionedStore(subdomain);
  const category = (await find(store.id, slug)) ?? (await redirectOldSlug(store, subdomain, "CATEGORY", slug));
  const to = (s: string) => storefrontPath(subdomain, `/category/${s}`);
  return (
    <FashionListing
      store={store} param={subdomain} params={await searchParams} base={{ kind: "category", ids: [category.id, ...category.children.map((c) => c.id)] }} path={to(slug)} heading={category.name}
      crumbs={[{ name: "Home", href: storefrontPath(subdomain) }, ...(category.parent ? [{ name: category.parent.name, href: to(category.parent.slug) }] : []), { name: category.name, href: to(slug) }]}
      banner={<ListingBanner storeId={store.id} mediaId={category.imageMediaId} />}
      description={category.description && <RichText text={category.description} className="mt-3 max-w-2xl space-y-3 text-(--c-muted)" />}
      chips={
        category.children.length > 0 && (
          <ul aria-label={`Below ${category.name}`} className="mt-4 flex flex-wrap gap-2">
            {category.children.map((c) => (
              <li key={c.id}>
                <Link href={to(c.slug)} className="inline-flex min-h-10 items-center border border-(--c-border) px-4 text-xs hover:border-(--c-text)">{c.name}</Link>
              </li>
            ))}
          </ul>
        )
      }
      emptyText="No products here yet."
    />
  );
}
