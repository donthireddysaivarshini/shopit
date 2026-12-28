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

function isHexColor(val: string | undefined): val is string {
  return typeof val === "string" && /^#[0-9a-fA-F]{6}$/.test(val.trim());
}

export function FashionHome({
  store,
  subdomainParam,
  products,
  categories,
  customFieldDefs,
  searchParams,
  ratings,
  promises = [],
}: TemplateHomeProps) {
  const theme = parseStoreTheme(store.theme);

  const effectiveTokens = {
    ...FASHION_DEFAULT_THEME_DOCUMENT.tokens,
    accent: isHexColor(theme.primaryColor) ? theme.primaryColor : FASHION_DEFAULT_THEME_DOCUMENT.tokens.accent,
    foreground: isHexColor(theme.secondaryColor) ? theme.secondaryColor : FASHION_DEFAULT_THEME_DOCUMENT.tokens.foreground,
    accentForeground: "#FFFFFF",
  };

  const cssVars = themeTokensToCssVars(effectiveTokens) as CSSProperties;

  const sections = resolveThemeSections(FASHION_DEFAULT_THEME_DOCUMENT, {
    availableCategorySlugs: new Set(categories.map((c) => c.slug)),
    availableProductIds: new Set(products.map((p) => p.id)),
  });

  return (
    <div
      style={cssVars}
      className="space-y-12 bg-[var(--st-bg)] text-[var(--st-fg)] sm:space-y-14"
    >
      {sections.map((section) => {
        if (section.type === "announcement-bar") {
          // Avoid duplicating the announcement bar already rendered by StorefrontLayout.
          if (store.announcementEnabled && store.announcementText) return null;
          const text = store.announcementText || String(section.settings.text ?? "");
          if (!text) return null;
          return (
            <div
              key={section.id}
              className="border-y border-[var(--st-border)] bg-[var(--st-surface)] px-4 py-2 text-center font-sans text-[11px] font-medium uppercase tracking-[0.18em] text-[var(--st-fg)]"
            >
              {text}
            </div>
          );
        }

        if (section.type === "hero-banner") {
          const heroEyebrow = String(section.settings.eyebrow || "Lookbook");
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
                className="aspect-[4/3] w-full object-cover sm:aspect-[16/7]"
              />
              <div className="absolute inset-0 flex flex-col items-start justify-end bg-linear-to-t from-black/80 via-black/30 to-transparent p-5 sm:p-12">
                <p className="text-[10px] font-medium uppercase tracking-[0.25em] text-white/85 sm:text-[11px]">
                  {store.name} · {heroEyebrow}
                </p>
                <h1 className="mt-2 max-w-2xl text-2xl font-light leading-tight text-white sm:text-5xl">
                  {theme.heroHeadline}
                </h1>
                <p className="mt-2 max-w-lg font-sans text-xs tracking-wide text-white/85 sm:mt-3 sm:text-sm">
                  {theme.heroSubtext}
                </p>
                <Link
                  href={ctaHref}
                  className="mt-4 inline-block border border-[var(--st-accent)] bg-[var(--st-accent)] px-5 py-2 font-sans text-[11px] font-semibold uppercase tracking-[0.18em] text-[var(--st-accent-fg)] transition hover:opacity-90 sm:mt-6 sm:px-6 sm:py-2.5 sm:text-xs"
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
              className="border-y border-[var(--st-border)] py-5 font-sans sm:py-6"
            >
              <div className="flex flex-wrap items-center justify-between gap-4">
                <span className="text-xs font-medium uppercase tracking-[0.2em] text-[var(--st-muted)]">
                  {String(section.settings.heading || "Curated Edits")}
                </span>
                <div className="flex flex-wrap gap-3 sm:gap-4">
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
            <section key={section.id} id="catalogue" className="space-y-6 sm:space-y-8">
              <div className="flex flex-wrap items-end justify-between gap-4">
                <h2 className="text-xl font-light tracking-tight text-[var(--st-fg)] sm:text-2xl">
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
                    className="mb-6 flex flex-wrap items-center gap-3 border-b border-[var(--st-border)] pb-5 text-xs uppercase tracking-wide sm:mb-8 sm:pb-6"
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
                  className="grid grid-cols-1 gap-x-8 gap-y-12 sm:grid-cols-2 lg:grid-cols-3"
                />
              )}
            </section>
          );
        }

        if (section.type === "editorial-split") {
          return (
            <section
              key={section.id}
              className="grid grid-cols-1 items-center gap-6 border border-[var(--st-border)] bg-[var(--st-surface)] p-6 md:grid-cols-2 md:gap-8 md:p-12"
            >
              <div className="space-y-3 sm:space-y-4">
                <p className="font-sans text-[11px] font-medium uppercase tracking-[0.22em] text-[var(--st-muted)]">
                  {String(section.settings.eyebrow || "")}
                </p>
                <h2 className="text-2xl font-light leading-tight text-[var(--st-fg)] sm:text-3xl">
                  {String(section.settings.heading || "")}
                </h2>
                <p className="font-sans text-sm leading-relaxed text-[var(--st-muted)]">
                  {String(section.settings.body || "")}
                </p>
              </div>
              <div
                className="border bg-[var(--st-bg)] p-5 font-sans text-xs uppercase tracking-[0.16em] text-[var(--st-muted)] sm:p-6"
                style={{ borderColor: "var(--st-accent)" }}
              >
                <p className="font-semibold text-[var(--st-fg)]">{store.name}</p>
                <p className="mt-2 normal-case tracking-normal text-sm leading-relaxed">
                  Every product listing, price, and policy shown on this storefront is managed directly from the merchant dashboard.
                </p>
              </div>
            </section>
          );
        }

        if (section.type === "feature-strip" && Array.isArray(section.settings.items)) {
          const written = section.settings.items as Array<{ title: string; description?: string }>;
          const items = written.length > 0 ? written : promises.map((title) => ({ title, description: "" }));
          if (items.length === 0) return null;
          return (
            <section
              key={section.id}
              className="grid grid-cols-1 gap-6 border-y border-[var(--st-border)] py-8 font-sans sm:grid-cols-2 lg:grid-cols-4"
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
