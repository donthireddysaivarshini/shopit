import { ProductGrid } from "@/components/storefront/discovery/product-grid";
import { FilterBar } from "@/components/storefront/discovery/filter-bar";
import type { TemplateHomeProps } from "@/lib/storefront-types";
import { parseStoreTheme } from "@/lib/theme";
import { fadeUpIn } from "@/lib/design-tokens";

export function MinimalHome({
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
      <section className={`py-14 text-center ${fadeUpIn}`}>
        <h1 className="text-5xl font-light tracking-tight">{theme.heroHeadline}</h1>
        <p className="mx-auto mt-4 max-w-md text-neutral-500">{theme.heroSubtext}</p>
      </section>
      <FilterBar categories={categories} customFieldDefs={customFieldDefs} searchParams={searchParams} />
      {products.length === 0 ? (
        <p className="text-center text-sm text-neutral-400">No products match. Try clearing filters.</p>
      ) : (
        <ProductGrid
          store={store}
          subdomainParam={subdomainParam}
          products={products}
          ratings={ratings}
          className="grid grid-cols-2 gap-x-8 gap-y-12 sm:grid-cols-3"
        />
      )}
    </div>
  );
}
