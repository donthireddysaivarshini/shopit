import Link from "next/link";
import { storefrontPath } from "@/lib/storefront-url";
import { ProductGrid } from "@/components/storefront/discovery/product-grid";
import { FilterBar } from "@/components/storefront/discovery/filter-bar";
import { ProductImage } from "@/components/storefront/product-image";
import type { TemplateHomeProps } from "@/lib/storefront-types";
import { parseStoreTheme } from "@/lib/theme";
import { formatPaise } from "@/lib/money";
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
  const heroDrop = products[0];

  return (
    <div className="space-y-12">
      <section className={`grid items-center gap-8 border-b border-white/10 py-14 lg:grid-cols-12 ${fadeUpIn}`}>
        <div className="lg:col-span-7">
          <span
            className="inline-block rounded px-2.5 py-1 text-[11px] font-bold uppercase tracking-widest text-black"
            style={{ backgroundColor: "var(--store-primary)" }}
          >
            Latest Drop
          </span>
          <h1
            className="mt-4 max-w-2xl text-5xl font-black uppercase leading-[0.95] sm:text-6xl"
            style={{ color: "var(--store-primary)" }}
          >
            {theme.heroHeadline}
          </h1>
          <p className="mt-4 max-w-lg text-lg text-white/75">{theme.heroSubtext}</p>
        </div>

        {heroDrop && (
          <Link
            href={storefrontPath(subdomainParam, `/products/${heroDrop.slug}`)}
            className="group block overflow-hidden rounded-xl border border-white/15 bg-white/5 p-3 transition-colors hover:border-white/40 lg:col-span-5"
          >
            <div className="overflow-hidden rounded-lg bg-black/40">
              <ProductImage
                src={heroDrop.images[0]}
                alt={heroDrop.name}
                className="aspect-[4/3] w-full object-cover transition-transform duration-300 group-hover:scale-105"
              />
            </div>
            <div className="mt-3 flex items-center justify-between px-1">
              <span className="text-sm font-bold uppercase tracking-wide text-white">{heroDrop.name}</span>
              <span className="font-mono text-sm font-bold" style={{ color: "var(--store-primary)" }}>
                {formatPaise(heroDrop.priceInPaise)}
              </span>
            </div>
          </Link>
        )}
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
