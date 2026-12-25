import Link from "next/link";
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
    <div className="space-y-12">
      <section className={`relative overflow-hidden rounded-xl ${fadeUpIn}`}>
        <ProductImage src={products[0]?.images[0]} alt="" className="aspect-[16/7] w-full object-cover" />
        <div className="absolute inset-0 flex flex-col items-start justify-end bg-linear-to-t from-black/65 via-black/20 to-transparent p-8 sm:p-12">
          <p className="text-[11px] font-medium uppercase tracking-[0.25em] text-white/80">{store.name} · Lookbook</p>
          <h1 className="mt-2 max-w-xl text-4xl font-light leading-tight text-white sm:text-5xl">
            {theme.heroHeadline}
          </h1>
          <p className="mt-3 max-w-md font-sans text-sm tracking-wide text-white/85">{theme.heroSubtext}</p>
        </div>
      </section>

      {categories.length > 0 && (
        <section className="border-y border-neutral-900/10 py-6 font-sans">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <span className="text-xs font-medium uppercase tracking-[0.2em] text-neutral-500">Curated Edits</span>
            <div className="flex flex-wrap gap-3">
              {categories.map((cat) => (
                <Link
                  key={cat.id}
                  href={`?category=${encodeURIComponent(cat.slug)}`}
                  className="text-xs uppercase tracking-wider text-neutral-800 underline-offset-4 hover:underline"
                >
                  {cat.name}
                </Link>
              ))}
            </div>
          </div>
        </section>
      )}

      <div className="font-sans">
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
