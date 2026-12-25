import Link from "next/link";
import { ProductGrid } from "@/components/storefront/discovery/product-grid";
import { FilterBar } from "@/components/storefront/discovery/filter-bar";
import type { TemplateHomeProps } from "@/lib/storefront-types";
import { parseStoreTheme } from "@/lib/theme";
import { fadeUpIn } from "@/lib/design-tokens";

export function ClassicHome({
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
        className={`rounded-xl px-8 py-16 text-center text-white shadow-pop ${fadeUpIn}`}
        style={{ background: "var(--store-primary)" }}
      >
        <p className="text-xs font-medium uppercase tracking-[0.2em] text-white/75">{store.name}</p>
        <h1 className="mt-3 text-4xl font-bold sm:text-5xl">{theme.heroHeadline}</h1>
        <p className="mx-auto mt-3 max-w-lg text-white/90">{theme.heroSubtext}</p>
        <div className="mt-6 flex flex-wrap justify-center gap-3 text-xs font-medium text-white/90">
          <span className="rounded-full bg-white/15 px-3.5 py-1">Quality Checked</span>
          <span className="rounded-full bg-white/15 px-3.5 py-1">Pan-India Delivery</span>
          <span className="rounded-full bg-white/15 px-3.5 py-1">Easy Returns</span>
        </div>
      </section>

      {categories.length > 0 && (
        <section>
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-neutral-500">Shop by Category</h2>
            <Link href={`/storefront/${subdomainParam}`} className="text-xs font-medium underline">
              View all
            </Link>
          </div>
          <div className="flex flex-wrap gap-2">
            {categories.map((cat) => (
              <Link
                key={cat.id}
                href={`?category=${encodeURIComponent(cat.slug)}`}
                className="rounded-lg border border-neutral-200 bg-white px-4 py-2 text-xs font-medium text-neutral-800 transition-colors hover:border-neutral-900"
              >
                {cat.name}
              </Link>
            ))}
          </div>
        </section>
      )}

      <div>
        <h2 className="mb-6 border-b border-neutral-200 pb-2.5 text-lg font-bold">Our Collection</h2>
        <FilterBar
          categories={categories}
          customFieldDefs={customFieldDefs}
          searchParams={searchParams}
          className="mb-8 flex flex-wrap items-center gap-3 rounded-xl border border-neutral-200 bg-white p-3"
        />
        {products.length === 0 ? (
          <p className="text-sm text-neutral-500">No products match. Try clearing filters.</p>
        ) : (
          <ProductGrid
            store={store}
            subdomainParam={subdomainParam}
            products={products}
            ratings={ratings}
            className="grid grid-cols-2 gap-6 sm:grid-cols-3"
          />
        )}
      </div>
    </div>
  );
}
