import Link from "next/link";
import { storefrontPath } from "@/lib/storefront-url";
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
    <div className="space-y-10">
      <section
        className={`rounded-2xl px-8 py-14 text-center text-white shadow-pop ${fadeUpIn}`}
        style={{ background: "var(--store-primary)" }}
      >
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-white/80">{store.name} · Kitchen &amp; Menu</p>
        <h1 className="mt-3 text-4xl font-bold sm:text-5xl">{theme.heroHeadline}</h1>
        <p className="mx-auto mt-3 max-w-lg text-white/90">{theme.heroSubtext}</p>
        <div className="mt-6 flex flex-wrap justify-center gap-3 text-xs font-medium text-white/95">
          <span className="rounded-full bg-black/15 px-3.5 py-1">Freshly Prepared</span>
          <span className="rounded-full bg-black/15 px-3.5 py-1">Hygienic Packing</span>
          <span className="rounded-full bg-black/15 px-3.5 py-1">Fast Dispatch</span>
        </div>
      </section>

      {categories.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href={storefrontPath(subdomainParam)}
            className="rounded-full border border-neutral-300 bg-white px-4 py-1.5 text-xs font-semibold text-neutral-800 hover:border-black"
          >
            All Items
          </Link>
          {categories.map((cat) => (
            <Link
              key={cat.id}
              href={`?category=${encodeURIComponent(cat.slug)}`}
              className="rounded-full border border-neutral-200 bg-white px-4 py-1.5 text-xs font-semibold text-neutral-700 hover:border-black hover:text-black"
            >
              {cat.name}
            </Link>
          ))}
        </div>
      )}

      <FilterBar
        categories={categories}
        customFieldDefs={customFieldDefs}
        searchParams={searchParams}
        className="flex flex-wrap items-center gap-3 rounded-xl border border-neutral-200 bg-white p-3"
      />

      <div>
        <h2 className="mb-6 text-lg font-bold" style={{ color: "var(--store-primary)" }}>
          Today&apos;s Menu
        </h2>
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
    </div>
  );
}
