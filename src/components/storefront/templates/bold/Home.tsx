import { ProductGrid } from "@/components/storefront/discovery/product-grid";
import { FilterBar } from "@/components/storefront/discovery/filter-bar";
import type { TemplateHomeProps } from "@/lib/storefront-types";
import { parseStoreTheme } from "@/lib/theme";
import { fadeUpIn } from "@/lib/design-tokens";

export function BoldHome({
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
      <section className={`py-20 ${fadeUpIn}`}>
        <h1
          className="max-w-2xl text-6xl font-black uppercase leading-[0.95]"
          style={{ color: "var(--store-primary)" }}
        >
          {theme.heroHeadline}
        </h1>
        <p className="mt-4 max-w-lg text-lg text-white/70">{theme.heroSubtext}</p>
      </section>
      <FilterBar
        categories={categories}
        customFieldDefs={customFieldDefs}
        searchParams={searchParams}
        className="mb-10 flex flex-wrap items-center gap-3 rounded-xl border border-white/10 bg-white/5 p-3"
      />
      {products.length === 0 ? (
        <p className="text-sm text-white/50">No products match. Try clearing filters.</p>
      ) : (
        <ProductGrid
          store={store}
          subdomainParam={subdomainParam}
          products={products}
          ratings={ratings}
          className="grid grid-cols-2 gap-x-6 gap-y-10 sm:grid-cols-4"
        />
      )}
    </div>
  );
}
