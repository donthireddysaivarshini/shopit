import Link from "next/link";
import { storefrontPath } from "@/lib/storefront-url";
import { ProductGrid } from "@/components/storefront/discovery/product-grid";
import { FilterBar } from "@/components/storefront/discovery/filter-bar";
import { ProductImage } from "@/components/storefront/product-image";
import type { TemplateHomeProps } from "@/lib/storefront-types";
import { parseStoreTheme } from "@/lib/theme";
import { formatPaise } from "@/lib/money";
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
  const flagship = products[0];

  return (
    <div className="space-y-10">
      <section className={`grid items-center gap-8 border-b border-slate-800 pb-12 lg:grid-cols-12 ${fadeUpIn}`}>
        <div className="lg:col-span-7">
          <p className="mb-3 text-xs uppercase tracking-[0.25em] opacity-60">{"//"} {store.name} Hardware</p>
          <h1 className="max-w-2xl text-4xl font-bold leading-tight sm:text-5xl" style={{ color: "var(--store-primary)" }}>
            {theme.heroHeadline}
          </h1>
          <p className="mt-4 max-w-lg text-slate-400">{theme.heroSubtext}</p>
          <div className="mt-6 grid max-w-lg grid-cols-3 gap-3 text-[11px] text-slate-300">
            <div className="rounded-lg border border-slate-800 bg-slate-900/60 px-3 py-2">Genuine Warranty</div>
            <div className="rounded-lg border border-slate-800 bg-slate-900/60 px-3 py-2">Quality Tested</div>
            <div className="rounded-lg border border-slate-800 bg-slate-900/60 px-3 py-2">Express Dispatch</div>
          </div>
        </div>

        {flagship && (
          <Link
            href={storefrontPath(subdomainParam, `/products/${flagship.slug}`)}
            className="group block rounded-xl border border-slate-800 bg-slate-900/60 p-4 transition-colors hover:border-slate-600 lg:col-span-5"
          >
            <div className="overflow-hidden rounded-lg bg-slate-950">
              <ProductImage
                src={flagship.images[0]}
                alt={flagship.name}
                className="aspect-[16/10] w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
              />
            </div>
            <div className="mt-3 flex items-center justify-between">
              <div>
                <p className="text-[10px] uppercase tracking-wider text-slate-400">Flagship Device</p>
                <p className="text-sm font-semibold text-white">{flagship.name}</p>
              </div>
              <span className="font-mono text-sm font-bold" style={{ color: "var(--store-primary)" }}>
                {formatPaise(flagship.priceInPaise)}
              </span>
            </div>
          </Link>
        )}
      </section>

      <FilterBar
        categories={categories}
        customFieldDefs={customFieldDefs}
        searchParams={searchParams}
        className="flex flex-wrap items-center gap-3 rounded-lg border border-slate-800 bg-slate-900/50 p-3 text-slate-100"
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
