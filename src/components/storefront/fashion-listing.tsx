import type { Metadata } from "next";
import { permanentRedirect, notFound } from "next/navigation";
import type { ReactNode } from "react";
import { isFiltered, listingQuery, parseListingParams, type ListingSort, type SearchParams } from "@/lib/catalog/listing";
import { getListing, type ListingBase } from "@/lib/catalog/listing-data";
import { prisma } from "@/lib/db";
import { getStoreByParam } from "@/lib/store-resolution";
import { pageMetadata, plainExcerpt } from "@/lib/storefront-seo";
import { storefrontPath } from "@/lib/storefront-url";
import { isSectioned, loadThemePage } from "@/lib/themes/page";
import { safeJsonLd } from "@/lib/seo";
import type { SectionOf } from "@/templates/core/define";
import { Breadcrumb, ListingView } from "@/templates/fashion/listing";
import { Sections } from "@/templates/fashion/render";
import type { collectionMain } from "@/templates/fashion/sections";
import { Container } from "@/templates/fashion/ui";

type Store = NonNullable<Awaited<ReturnType<typeof getStoreByParam>>>;

/** These pages exist for templates made of sections; the older templates list products on their home page. */
export async function requireSectionedStore(param: string): Promise<Store> {
  const store = await getStoreByParam(param);
  if (!store || !isSectioned(store)) notFound();
  return store;
}

/** An old address answers with a permanent redirect, an unknown one with 404 (SF-PLP-06). */
export async function redirectOldSlug(store: Store, param: string, entityType: "COLLECTION" | "CATEGORY", oldSlug: string): Promise<never> {
  const moved = await prisma.slugRedirect.findUnique({ where: { storeId_entityType_oldSlug: { storeId: store.id, entityType, oldSlug } } });
  if (moved) permanentRedirect(storefrontPath(param, `${entityType === "CATEGORY" ? "/category" : "/collections"}/${moved.newSlug}`));
  notFound();
}

/** Filtered and sorted views are not for search engines; later pages point to themselves (SF-SEO-02, 03). */
export function listingMetadata(input: { title: string; seoTitle?: string | null; description?: string | null; path: string; params: SearchParams; image?: string }): Metadata {
  const filters = parseListingParams(input.params);
  const hidden = isFiltered(filters) || filters.sort !== null;
  const page = filters.page > 1 ? `?page=${filters.page}` : "";
  return {
    ...pageMetadata({
      title: (input.seoTitle || input.title) + (filters.page > 1 ? `, page ${filters.page}` : ""),
      description: input.description ? plainExcerpt(input.description) : undefined,
      path: hidden ? input.path : input.path + page,
      image: input.image,
    }),
    ...(hidden ? { robots: { index: false, follow: true } } : {}),
  };
}

export async function BreadcrumbLd({ origin, items }: { origin: string; items: { name: string; href: string }[] }) {
  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{
        __html: safeJsonLd({
          "@context": "https://schema.org",
          "@type": "BreadcrumbList",
          itemListElement: items.map((item, i) => ({ "@type": "ListItem", position: i + 1, name: item.name, item: `${origin}${item.href}` })),
        }),
      }}
    />
  );
}

export async function FashionListing({
  store, param, params, base, path, heading, crumbs, banner, description, chips, emptyText,
}: {
  store: Store; param: string; params: SearchParams; base: ListingBase; path: string; heading: string; crumbs: { name: string; href: string }[];
  banner?: ReactNode; description?: ReactNode; chips?: ReactNode; emptyText: string;
}) {
  const { sections, ...theme } = await loadThemePage(store, param, "collection");
  const main = sections.find((s) => s.type === "collection_main") as unknown as SectionOf<typeof collectionMain>;
  const s = main.settings;
  const filters = parseListingParams(params);
  if (filters.sort === "relevance") filters.sort = null;
  const defaultSort = s.defaultSort as ListingSort;
  const listing = await getListing({ storeId: store.id, subdomainParam: param, base, filters, pageSize: Number(s.pageSize), defaultSort });

  return (
    <div data-full-width>
      <Sections
        sections={sections}
        {...theme}
        main={{
          collection_main: (
            <>
              {s.showBreadcrumb && (
                <Container>
                  <Breadcrumb items={crumbs} />
                </Container>
              )}
              {s.showBanner && banner}
              <ListingView
                key={path + listingQuery(filters)}
                listing={listing}
                filters={filters}
                globals={theme.globals}
                path={path}
                defaultSort={defaultSort}
                sorts={["featured", "newest", "best-selling", "price-asc", "price-desc"]}
                heading={heading}
                intro={
                  <>
                    {s.showDescription && description}
                    {s.showSubcategories && chips}
                  </>
                }
                options={{
                  columnsDesktop: s.columnsDesktop, columnsMobile: s.columnsMobile, pagination: s.pagination, filterLayout: s.filterLayout,
                  show: { price: s.filterPrice, options: s.filterOptions, stock: s.filterAvailability, sale: s.filterDiscount, brand: s.filterBrand, category: s.filterCategory },
                }}
                empty={<p className="py-20 text-center">{emptyText}</p>}
              />
            </>
          ),
        }}
      />
    </div>
  );
}
