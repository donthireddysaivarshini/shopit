import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { getStoreByParam } from "@/lib/store-resolution";
import { pageMetadata } from "@/lib/storefront-seo";
import type { Metadata } from "next";
import { getTemplateComponents } from "@/lib/template-registry";
import { buildProductWhere, sortOrderFor, filterByCustomFields } from "@/lib/product-discovery";
import { SELLABLE_PRODUCT_WHERE } from "@/lib/catalog/sellable";
import { computeRatingStats } from "@/lib/reviews";
import { isSectioned, loadThemePage } from "@/lib/themes/page";
import type { RenderedSection } from "@/lib/themes/resolve";
import { Sections } from "@/templates/fashion/render";
import { getStorePromises } from "@/lib/store-promises";

/** Filtered and sorted views stay out of the index and point to the plain page (SF-SEO-03). */
export async function generateMetadata({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}): Promise<Metadata> {
  const filtered = Object.keys(await searchParams).length > 0;
  return { ...pageMetadata({ path: "/" }), ...(filtered ? { robots: { index: false, follow: true } } : {}) };
}

/** The first slide with a heading is the main heading of the page. */
const hasMainHeading = (sections: RenderedSection[]) =>
  sections.some((s) => s.type === "hero_slider" && (s.blocks[0]?.settings as { heading?: string } | undefined)?.heading);

export default async function StorefrontHomePage({
  params,
  searchParams,
}: {
  params: Promise<{ subdomain: string }>;
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const { subdomain } = await params;
  const sp = await searchParams;
  const store = await getStoreByParam(subdomain);
  if (!store) notFound();

  if (isSectioned(store)) {
    const { sections, ...theme } = await loadThemePage(store, subdomain, "home");
    return (
      <div data-full-width>
        {/* A home page needs one main heading, also when the first section has none. */}
        {!hasMainHeading(sections) && <h1 className="sr-only">{store.name}</h1>}
        <Sections sections={sections} {...theme} />
      </div>
    );
  }

  const [categories, customFieldDefs, sections, collections, promises] = await Promise.all([
    prisma.category.findMany({ where: { storeId: store.id, isVisible: true, OR: [{ parentId: null }, { parent: { isVisible: true } }] }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }] }),
    prisma.customFieldDefinition.findMany({ where: { storeId: store.id, scope: "PRODUCT" }, orderBy: { sortOrder: "asc" } }),
    prisma.themeSection.findMany({ where: { storeId: store.id, isEnabled: true }, orderBy: { sortOrder: "asc" } }),
    prisma.collection.findMany({ where: { storeId: store.id, isActive: true, products: { some: { product: SELLABLE_PRODUCT_WHERE } } }, orderBy: { createdAt: "desc" } }),
    getStorePromises(store),
  ]);

  const rawProducts = await prisma.product.findMany({
    where: buildProductWhere(store.id, sp),
    orderBy: sortOrderFor(sp.sort),
    include: { reviews: { where: { status: "APPROVED", store: { NOT: { settings: { path: ["reviews", "enabled"], equals: false } } } }, select: { rating: true } } },
  });

  const selectFieldKeys = customFieldDefs.filter((def) => def.fieldType === "SELECT").map((def) => def.key);
  const products = filterByCustomFields(rawProducts, selectFieldKeys, sp);

  const ratings = Object.fromEntries(products.map((product) => [product.id, computeRatingStats(product.reviews)]));

  const { Home } = getTemplateComponents(store.template.key);
  const showTrustBadges = sections.some((s) => s.type === "TRUST_BADGES");
  const showCollectionsStrip = collections.length > 0 && sections.some((s) => s.type === "COLLECTIONS");

  return (
    <div className="space-y-8">
      <Home
        store={store}
        subdomainParam={subdomain}
        products={products}
        categories={categories}
        customFieldDefs={customFieldDefs}
        searchParams={sp}
        ratings={ratings}
        promises={promises}
      />

      {showCollectionsStrip && (
        <section className="mx-auto max-w-4xl rounded-2xl border border-neutral-200/70 bg-neutral-50/70 p-6">
          <h2 className="mb-3 text-sm font-bold uppercase tracking-wide text-neutral-500">Shop collections</h2>
          <div className="flex flex-wrap gap-2">
            {collections.map((c) => (
              <span
                key={c.id}
                className="rounded-full border border-neutral-200 bg-white px-4 py-1.5 text-xs font-semibold text-neutral-800"
              >
                {c.name}
              </span>
            ))}
          </div>
        </section>
      )}

      {showTrustBadges && promises.length > 0 && (
        <section className="mx-auto grid max-w-4xl grid-cols-1 gap-3 rounded-2xl border border-neutral-200/70 bg-white p-5 text-center text-xs font-semibold text-neutral-700 sm:grid-cols-2 lg:grid-cols-4">
          {promises.map((promise) => (
            <div key={promise}>{promise}</div>
          ))}
        </section>
      )}
    </div>
  );
}
