import { ProductGrid } from "@/components/storefront/discovery/product-grid";
import { FilterBar } from "@/components/storefront/discovery/filter-bar";
import type { TemplateHomeProps } from "@/lib/storefront-types";
import { parseStoreTheme } from "@/lib/theme";
import { fadeUpIn } from "@/lib/design-tokens";

export function ElectronicsHome({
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
      <section className={`border-b border-slate-800 pb-12 ${fadeUpIn}`}>
        <p className="mb-3 text-xs uppercase tracking-[0.3em] opacity-50">{"// next-gen inventory"}</p>
        <h1 className="max-w-2xl text-5xl font-bold leading-tight" style={{ color: "var(--store-primary)" }}>
          {theme.heroHeadline}
        </h1>
        <p className="mt-4 max-w-lg text-slate-400">{theme.heroSubtext}</p>
      </section>

      <FilterBar
        categories={categories}
        customFieldDefs={customFieldDefs}
        searchParams={searchParams}
        className="my-8 flex flex-wrap items-center gap-3 rounded-lg border border-slate-800 bg-slate-900/50 p-3 text-slate-100"
      />

      {products.length === 0 ? (
        <p className="text-sm text-slate-500">No matches found. Try clearing filters.</p>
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
