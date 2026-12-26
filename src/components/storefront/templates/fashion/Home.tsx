import type { CSSProperties } from "react";
import Link from "next/link";
import { ProductGrid } from "@/components/storefront/discovery/product-grid";
import { FilterBar } from "@/components/storefront/discovery/filter-bar";
import { ProductImage } from "@/components/storefront/product-image";
import type { TemplateHomeProps } from "@/lib/storefront-types";
import { parseStoreTheme } from "@/lib/theme";
import { fadeUpIn } from "@/lib/design-tokens";
import { themeTokensToCssVars } from "@/templates/core/css-vars";
import { resolveThemeSections } from "@/templates/core/resolver";
import { FASHION_DEFAULT_THEME_DOCUMENT } from "@/templates/fashion/preset";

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
  const cssVars = themeTokensToCssVars(FASHION_DEFAULT_THEME_DOCUMENT.tokens) as CSSProperties;

  const sections = resolveThemeSections(FASHION_DEFAULT_THEME_DOCUMENT, {
    availableCategorySlugs: new Set(categories.map((c) => c.slug)),
    availableProductIds: new Set(products.map((p) => p.id)),
  });

  return (
    <div
      style={cssVars}
      className="space-y-14 bg-[var(--st-bg)] text-[var(--st-fg)]"
    >
      {sections.map((section) => {
        if (section.type === "announcement-bar") {
          return (
            <div
              key={section.id}
              className="border-y border-[var(--st-border)] bg-[var(--st-surface)] px-4 py-2 text-center font-sans text-[11px] font-medium uppercase tracking-[0.18em] text-[var(--st-fg)]"
            >
              {String(section.settings.text ?? "")}
            </div>
          );
        }

        if (section.type === "hero-banner") {
          const heroEyebrow = String(section.settings.eyebrow || `${store.name} · Lookbook`);
          const ctaLabel = String(section.settings.ctaLabel || "Shop collection");
          const ctaHref = String(section.settings.ctaHref || "#catalogue");
          return (
            <section
              key={section.id}
              className={`relative overflow-hidden border border-[var(--st-border)] ${fadeUpIn}`}
            >
              <ProductImage
                src={products[0]?.images[0]}
                alt={theme.heroHeadline || store.name}
                className="aspect-[16/7] w-full object-cover"
              />
              <div className="absolute inset-0 flex flex-col items-start justify-end bg-linear-to-t from-black/75 via-black/25 to-transparent p-8 sm:p-12">
                <p className="text-[11px] font-medium uppercase tracking-[0.25em] text-white/85">
                  {store.name} · {heroEyebrow}
                </p>
                <h1 className="mt-2 max-w-2xl text-4xl font-light leading-tight text-white sm:text-5xl">
                  {theme.heroHeadline}
                </h1>
                <p className="mt-3 max-w-lg font-sans text-sm tracking-wide text-white/85">
                  {theme.heroSubtext}
                </p>
                <Link
                  href={ctaHref}
                  className="mt-6 inline-block border border-[var(--st-accent)] bg-[var(--st-accent)] px-6 py-2.5 font-sans text-xs font-semibold uppercase tracking-[0.18em] text-[var(--st-accent-fg)] transition hover:opacity-90"
                >
                  {ctaLabel}
                </Link>
              </div>
            </section>
          );
        }

        if (section.type === "category-strip" && categories.length > 0) {
          return (
            <section
              key={section.id}
              className="border-y border-[var(--st-border)] py-6 font-sans"
            >
              <div className="flex flex-wrap items-center justify-between gap-4">
                <span className="text-xs font-medium uppercase tracking-[0.2em] text-[var(--st-muted)]">
                  {String(section.settings.heading || "Curated Edits")}
                </span>
                <div className="flex flex-wrap gap-4">
                  {categories.map((cat) => (
                    <Link
                      key={cat.id}
                      href={`?category=${encodeURIComponent(cat.slug)}`}
                      className="text-xs uppercase tracking-wider text-[var(--st-fg)] underline-offset-4 hover:underline"
                    >
                      {cat.name}
                    </Link>
                  ))}
                </div>
              </div>
            </section>
          );
        }

        if (section.type === "product-grid") {
          return (
            <section key={section.id} id="catalogue" className="space-y-8">
              <div className="flex flex-wrap items-end justify-between gap-4">
                <h2 className="text-2xl font-light tracking-tight text-[var(--st-fg)]">
                  {String(section.settings.heading || "Featured Pieces")}
                </h2>
                <span className="font-sans text-xs uppercase tracking-[0.18em] text-[var(--st-muted)]">
                  {products.length} {products.length === 1 ? "item" : "items"}
                </span>
              </div>

              {Boolean(section.settings.showFilters) && (
                <div className="font-sans">
                  <FilterBar
                    categories={categories}
                    customFieldDefs={customFieldDefs}
                    searchParams={searchParams}
                    className="mb-8 flex flex-wrap items-center gap-3 border-b border-[var(--st-border)] pb-6 text-xs uppercase tracking-wide"
                  />
                </div>
              )}

              {products.length === 0 ? (
                <p className="font-sans text-sm text-[var(--st-muted)]">
                  No pieces match. Try clearing filters.
                </p>
              ) : (
                <ProductGrid
                  store={store}
                  subdomainParam={subdomainParam}
                  products={products}
                  ratings={ratings}
                  className="grid grid-cols-1 gap-x-8 gap-y-14 sm:grid-cols-2 lg:grid-cols-3"
                />
              )}
            </section>
          );
        }

        if (section.type === "editorial-split") {
          return (
            <section
              key={section.id}
              className="grid grid-cols-1 items-center gap-8 border border-[var(--st-border)] bg-[var(--st-surface)] p-8 md:grid-cols-2 md:p-12"
            >
              <div className="space-y-4">
                <p className="font-sans text-[11px] font-medium uppercase tracking-[0.22em] text-[var(--st-muted)]">
                  {String(section.settings.eyebrow || "")}
                </p>
                <h2 className="text-3xl font-light leading-tight text-[var(--st-fg)]">
                  {String(section.settings.heading || "")}
                </h2>
                <p className="font-sans text-sm leading-relaxed text-[var(--st-muted)]">
                  {String(section.settings.body || "")}
                </p>
              </div>
              <div className="border border-[var(--st-border)] bg-[var(--st-bg)] p-6 font-sans text-xs uppercase tracking-[0.16em] text-[var(--st-muted)]">
                <p className="font-semibold text-[var(--st-fg)]">{store.name}</p>
                <p className="mt-2 normal-case tracking-normal text-sm leading-relaxed">
                  Every product listing, price, and policy shown on this storefront is managed directly from the merchant dashboard.
                </p>
              </div>
            </section>
          );
        }

        if (section.type === "feature-strip" && Array.isArray(section.settings.items)) {
          const items = section.settings.items as Array<{ title: string; description?: string }>;
          return (
            <section
              key={section.id}
              className="grid grid-cols-1 gap-6 border-y border-[var(--st-border)] py-8 font-sans md:grid-cols-3"
            >
              {items.map((item, idx) => (
                <div key={`${section.id}-${idx}`} className="space-y-1">
                  <h3 className="text-xs font-semibold uppercase tracking-[0.18em] text-[var(--st-fg)]">
                    {item.title}
                  </h3>
                  {item.description && (
                    <p className="text-sm leading-relaxed text-[var(--st-muted)]">
                      {item.description}
                    </p>
                  )}
                </div>
              ))}
            </section>
          );
        }

        return null;
      })}
    </div>
  );
}
