import { ProductGrid } from "@/components/storefront/discovery/product-grid";
import { FilterBar } from "@/components/storefront/discovery/filter-bar";
import type { TemplateHomeProps } from "@/lib/storefront-types";
import { parseStoreTheme } from "@/lib/theme";
import { fadeUpIn } from "@/lib/design-tokens";

export function FoodHome({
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
        className={`rounded-3xl bg-linear-to-br from-amber-400 via-orange-400 to-rose-400 px-8 py-16 text-center text-white shadow-pop ${fadeUpIn}`}
      >
        <h1 className="text-4xl font-black">{theme.heroHeadline}</h1>
        <p className="mx-auto mt-3 max-w-lg text-white/90">{theme.heroSubtext}</p>
      </section>

      <FilterBar
        categories={categories}
        customFieldDefs={customFieldDefs}
        searchParams={searchParams}
        className="my-8 flex flex-wrap items-center gap-3 rounded-2xl border border-amber-200 bg-white p-3 shadow-lift"
      />

      <h2 className="mb-6 text-lg font-extrabold text-orange-600">Menu</h2>
      {products.length === 0 ? (
        <p className="text-sm text-neutral-500">Nothing matches — try clearing filters.</p>
      ) : (
        <ProductGrid
          store={store}
          subdomainParam={subdomainParam}
          products={products}
          ratings={ratings}
          className="grid grid-cols-2 gap-5 sm:grid-cols-3"
        />
      )}
    </div>
  );
}
