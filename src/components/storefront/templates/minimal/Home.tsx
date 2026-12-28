import Link from "next/link";
import { storefrontPath } from "@/lib/storefront-url";
import { ProductGrid } from "@/components/storefront/discovery/product-grid";
import { FilterBar } from "@/components/storefront/discovery/filter-bar";
import { ProductImage } from "@/components/storefront/product-image";
import type { TemplateHomeProps } from "@/lib/storefront-types";
import { parseStoreTheme } from "@/lib/theme";
import { formatPaise } from "@/lib/money";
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
  const spotlight = products[0];

  return (
    <div className="space-y-12">
      {/* Gallery-Style Editorial Split Hero */}
      <section className={`grid items-center gap-10 border-b border-neutral-200 py-10 md:grid-cols-12 ${fadeUpIn}`}>
        <div className="md:col-span-7">
          <p className="text-[11px] font-medium uppercase tracking-[0.2em] text-neutral-500">{store.name}</p>
          <h1 className="mt-4 text-4xl font-light tracking-tight text-neutral-950 sm:text-5xl">
            {theme.heroHeadline}
          </h1>
          <p className="mt-4 max-w-md text-base leading-relaxed text-neutral-600">{theme.heroSubtext}</p>
          {categories.length > 0 && (
            <div className="mt-6 flex flex-wrap gap-2">
              {categories.slice(0, 6).map((cat) => (
                <Link
                  key={cat.id}
                  href={`?category=${encodeURIComponent(cat.slug)}`}
                  className="rounded-full border border-neutral-300 px-3.5 py-1 text-xs font-medium text-neutral-700 transition-colors hover:border-black hover:text-black"
                >
                  {cat.name}
                </Link>
              ))}
            </div>
          )}
        </div>

        {spotlight && (
          <Link
            href={storefrontPath(subdomainParam, `/products/${spotlight.slug}`)}
            className="group block overflow-hidden rounded-xl border border-neutral-200 bg-white p-3 transition-colors hover:border-black md:col-span-5"
          >
            <div className="overflow-hidden rounded-lg bg-neutral-50">
              <ProductImage
                src={spotlight.images[0]}
                alt={spotlight.name}
                className="aspect-[4/3] w-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
              />
            </div>
            <div className="mt-3 flex items-center justify-between px-1">
              <div>
                <p className="text-[10px] uppercase tracking-wider text-neutral-400">Featured Piece</p>
                <p className="text-sm font-medium text-neutral-950">{spotlight.name}</p>
              </div>
              <span className="font-mono text-sm font-medium text-neutral-950">
                {formatPaise(spotlight.priceInPaise)}
              </span>
            </div>
          </Link>
        )}
      </section>

      <FilterBar categories={categories} customFieldDefs={customFieldDefs} searchParams={searchParams} />

      {products.length === 0 ? (
        <p className="py-12 text-center text-sm text-neutral-400">No products match. Try clearing filters.</p>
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
