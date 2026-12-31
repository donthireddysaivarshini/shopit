import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { requireSectionedStore } from "@/components/storefront/theme-listing";
import { listingQuery, parseListingParams, type SearchParams } from "@/lib/catalog/listing";
import { cleanSearch, getListing } from "@/lib/catalog/listing-data";
import { findProductCards } from "@/lib/catalog/product-cards";
import { storefrontPath } from "@/lib/storefront-url";
import { loadThemePage } from "@/lib/themes/page";
import type { SectionOf } from "@/templates/core/define";
import { TrackOnOpen } from "@/components/storefront/track-event";
import { ListingView } from "@/templates/shared/listing";
import type { searchMain } from "@/templates/shared/sections";
import { ProductGrid } from "@/templates/shared/cards";
import { Container, Heading } from "@/templates/shared/ui";

type Props = { params: Promise<{ subdomain: string }>; searchParams: Promise<SearchParams> };

const queryOf = (sp: SearchParams) => cleanSearch([sp.q].flat()[0] ?? "");

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  const q = queryOf(await searchParams);
  return { title: q ? `Search: ${q}` : "Search", robots: { index: false, follow: true } };
}

function SearchBox({ path, q }: { path: string; q: string }) {
  return (
    <form action={path} role="search" className="mx-auto flex max-w-xl border-b border-(--c-text)">
      <input type="search" name="q" defaultValue={q} minLength={2} maxLength={100} required aria-label="Search products" placeholder="Search products" className="h-12 flex-1 bg-transparent outline-none" />
      <button type="submit" className="min-h-11 px-4 text-xs">Search</button>
    </form>
  );
}

export default async function SearchPage({ params, searchParams }: Props) {
  const [{ subdomain }, sp] = await Promise.all([params, searchParams]);
  const store = await requireSectionedStore(subdomain);
  const path = storefrontPath(subdomain, "/search");
  const q = queryOf(sp);

  // The search symbol of the header opens this page without a question.
  if (q.length === 0) {
    return (
      <div className="py-16">
        <Heading level={1} size="lg" className="mb-8 text-center">Search</Heading>
        <SearchBox path={path} q="" />
      </div>
    );
  }
  if (q.length < 2) redirect(storefrontPath(subdomain, "/products"));

  const { sections, globals } = await loadThemePage(store, subdomain, "search");
  const settings = (sections.find((s) => s.type === "search_main") as unknown as SectionOf<typeof searchMain>).settings;
  const filters = parseListingParams(sp);
  if (filters.sort === "featured") filters.sort = null;
  const listing = await getListing({ storeId: store.id, subdomainParam: subdomain, base: { kind: "search", text: q }, filters, pageSize: 24, defaultSort: "relevance" });
  const popular =
    listing.unfiltered === 0
      ? await findProductCards(store.id, subdomain, { where: { collections: { some: { collection: { slug: "best-sellers", storeId: store.id } } } }, orderBy: [{ salesCount: "desc" }, { id: "asc" }], take: 8 })
      : [];

  return (
    <div data-full-width>
      {/* An email or phone number typed here by mistake goes nowhere (IN-30). */}
      {!/@|\d{7,}/.test(q) && <TrackOnOpen event={{ type: "search_submitted", term: q }} />}
      <ListingView
        key={q + listingQuery(filters)}
        listing={listing} filters={filters} globals={globals} path={path} defaultSort="relevance" extra={{ q }}
        sorts={["relevance", "newest", "best-selling", "price-asc", "price-desc"]}
        heading={`Results for “${q}”`}
        options={{ columnsDesktop: settings.columnsDesktop, columnsMobile: "2", pagination: "load_more", filterLayout: "drawer", show: { price: true, options: true, stock: true, sale: true, brand: true, category: true } }}
        empty={
          <div className="space-y-12 py-10">
            <p className="text-center">No results for “{q}”. Check the spelling or try another word.</p>
            <SearchBox path={path} q={q} />
            {popular.length > 0 && (
              <Container className="!px-0">
                <Heading className="mb-6">Best sellers</Heading>
                <ProductGrid products={popular} globals={globals} />
              </Container>
            )}
          </div>
        }
      />
    </div>
  );
}
