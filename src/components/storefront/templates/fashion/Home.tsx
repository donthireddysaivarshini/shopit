import { ProductGrid } from "@/components/storefront/discovery/product-grid";
import { FilterBar } from "@/components/storefront/discovery/filter-bar";
import { ProductImage } from "@/components/storefront/product-image";
import type { TemplateHomeProps } from "@/lib/storefront-types";
import { parseStoreTheme } from "@/lib/theme";
import { fadeUpIn } from "@/lib/design-tokens";

export function FashionHome({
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
      <section className={`relative overflow-hidden ${fadeUpIn}`}>
        <ProductImage src={products[0]?.images[0]} alt="" className="aspect-[16/7] w-full" />
        <div className="absolute inset-0 flex flex-col items-start justify-end bg-linear-to-t from-black/50 via-black/10 to-transparent p-10">
          <h1 className="max-w-xl text-5xl font-light leading-tight text-white">{theme.heroHeadline}</h1>
          <p className="mt-3 max-w-md font-sans text-sm tracking-wide text-white/85">{theme.heroSubtext}</p>
        </div>
      </section>

      <div className="mt-12 font-sans">
        <FilterBar
          categories={categories}
          customFieldDefs={customFieldDefs}
          searchParams={searchParams}
          className="mb-10 flex flex-wrap items-center gap-3 border-b border-neutral-900/10 pb-6 text-xs uppercase tracking-wide"
        />
      </div>

      {products.length === 0 ? (
        <p className="font-sans text-sm text-neutral-400">No pieces match. Try clearing filters.</p>
      ) : (
        <ProductGrid
          store={store}
          subdomainParam={subdomainParam}
          products={products}
          ratings={ratings}
          className="grid grid-cols-1 gap-x-10 gap-y-16 sm:grid-cols-2"
        />
      )}
    </div>
  );
}
