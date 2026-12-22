import { ProductGrid } from "@/components/storefront/discovery/product-grid";
import { FilterBar } from "@/components/storefront/discovery/filter-bar";
import type { TemplateHomeProps } from "@/lib/storefront-types";
import { parseStoreTheme } from "@/lib/theme";
import { fadeUpIn } from "@/lib/design-tokens";

export function ClassicHome({
  store,
  subdomainParam,
  products,
  categories,
  customFieldDefs,
  searchParams,
  ratings,
}: TemplateHomeProps) {
  const theme = parseStoreTheme(store.theme);

  return (
    <div>
      <section
        className={`rounded-xl px-8 py-16 text-center text-white shadow-pop ${fadeUpIn}`}
        style={{ background: "var(--store-primary)" }}
      >
        <h1 className="text-4xl font-bold">{theme.heroHeadline}</h1>
        <p className="mx-auto mt-3 max-w-lg text-white/90">{theme.heroSubtext}</p>
      </section>
      <h2 className="mt-12 mb-6 border-b-2 border-neutral-200 pb-2 text-lg font-bold">Our Collection</h2>
      <FilterBar
        categories={categories}
        customFieldDefs={customFieldDefs}
        searchParams={searchParams}
        className="mb-8 flex flex-wrap items-center gap-3 rounded-xl border border-neutral-200 bg-white p-3"
      />
      {products.length === 0 ? (
        <p className="text-sm text-neutral-500">No products match. Try clearing filters.</p>
      ) : (
        <ProductGrid
          store={store}
          subdomainParam={subdomainParam}
          products={products}
          ratings={ratings}
          className="grid grid-cols-2 gap-6 sm:grid-cols-3"
        />
      )}
    </div>
  );
}
