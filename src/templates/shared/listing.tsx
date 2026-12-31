import clsx from "clsx";
import Link from "next/link";
import type { ReactNode } from "react";
import type { Facet, ListingFilters, ListingSort } from "@/lib/catalog/listing";
import { isFiltered, listingQuery } from "@/lib/catalog/listing";
import type { Listing } from "@/lib/catalog/listing-data";
import type { ThemeGlobals } from "./globals";
import { FilterDrawer, FilterSidebar, LoadMore, SortSelect } from "./listing-client";
import { ProductGrid } from "./cards";
import { Container, Heading } from "./ui";

export type ListingOptions = {
  columnsDesktop: "3" | "4" | "5";
  columnsMobile: "1" | "2";
  pagination: "load_more" | "numbered";
  filterLayout: "drawer" | "sidebar";
  show: { price: boolean; options: boolean; stock: boolean; sale: boolean; brand: boolean; category: boolean };
};

const SORT_LABELS: Record<ListingSort, string> = {
  relevance: "Best match", featured: "Featured", newest: "Newest", "best-selling": "Best selling", "price-asc": "Price: low to high", "price-desc": "Price: high to low",
};
const LIST_ID = "product-list";

export function Breadcrumb({ items }: { items: { name: string; href: string }[] }) {
  return (
    <nav aria-label="Breadcrumb" className="py-4 text-xs text-(--c-muted)">
      <ol className="flex flex-wrap gap-x-2">
        {items.map((item, i) => (
          <li key={item.href + i} className="flex gap-2">
            {i > 0 && <span aria-hidden>/</span>}
            {i === items.length - 1 ? <span aria-current="page">{item.name}</span> : <Link href={item.href} className="underline-offset-2 hover:underline">{item.name}</Link>}
          </li>
        ))}
      </ol>
    </nav>
  );
}

const allowed = (facet: Facet, show: ListingOptions["show"]) => (facet.group === "brand" ? show.brand : facet.group === "category" ? show.category : show.options);

function FilterFields({ listing, filters, options, hidden }: { listing: Listing; filters: ListingFilters; options: ListingOptions; hidden: Record<string, string> }) {
  const box = "h-4 w-4 accent-(--c-primary)";
  const check = (name: string, value: string, label: ReactNode, count: number, chosen: boolean) => (
    <label key={name + value} className={clsx("flex min-h-10 items-center gap-3 text-[13px]", count === 0 && !chosen && "opacity-40")}>
      <input type="checkbox" name={name} value={value} defaultChecked={chosen} disabled={count === 0 && !chosen} className={box} />
      <span className="flex flex-1 items-center gap-2">{label}</span>
      <span className="text-(--c-muted)">{count}</span>
    </label>
  );
  const group = (title: string, content: ReactNode, open = true) => (
    <details key={title} open={open} className="border-b border-(--c-border) py-2">
      <summary className="flex min-h-11 cursor-pointer items-center text-xs font-medium">{title}</summary>
      <div className="pb-3">{content}</div>
    </details>
  );
  return (
    // New fields for a new answer: the boxes show what the address says.
    <div key={listingQuery(filters)}>
      {Object.entries(hidden).map(([name, value]) => <input key={name} type="hidden" name={name} value={value} />)}
      {filters.sort && <input type="hidden" name="sort" value={filters.sort} />}
      {listing.facets.filter((f) => allowed(f, options.show) && f.values.length > 0).map((facet) =>
        group(
          facet.label,
          facet.values.map((v) =>
            check(
              facet.group,
              v.value,
              <>
                {facet.group === "color" && listing.swatches[v.value] && <span aria-hidden className="h-4 w-4 rounded-full border border-(--c-border)" style={{ background: listing.swatches[v.value] }} />}
                {v.label}
              </>,
              v.count,
              v.chosen
            )
          ),
          facet.values.some((v) => v.chosen) || ["size", "color", "category"].includes(facet.group)
        )
      )}
      {options.show.price && listing.price && listing.price.min < listing.price.max &&
        group(
          "Price",
          <div className="flex items-center gap-2 text-[13px]">
            {(["min", "max"] as const).map((name) => (
              <label key={name} className="flex-1">
                <span className="text-(--c-muted)">{name === "min" ? "From ₹" : "To ₹"}</span>
                <input
                  name={name}
                  type="number"
                  inputMode="numeric"
                  min={0}
                  step={1}
                  placeholder={String(name === "min" ? Math.floor(listing.price!.min / 100) : Math.ceil(listing.price!.max / 100))}
                  defaultValue={(name === "min" ? filters.minPaise : filters.maxPaise) !== null ? (name === "min" ? filters.minPaise! : filters.maxPaise!) / 100 : ""}
                  className="mt-1 h-11 w-full rounded-(--r-corner) border border-(--c-border) bg-transparent px-3"
                />
              </label>
            ))}
          </div>
        )}
      {(options.show.stock || options.show.sale) && (
        <div className="py-3">
          {options.show.stock && check("stock", "in", "In stock only", listing.inStockCount, filters.inStock)}
          {options.show.sale && check("sale", "1", "Reduced price", listing.onSaleCount, filters.onSale)}
        </div>
      )}
    </div>
  );
}

export function ListingView({
  listing, filters, globals, options, path, defaultSort, sorts, heading, intro, extra = {}, empty, emptyFiltered,
}: {
  listing: Listing; filters: ListingFilters; globals: ThemeGlobals; options: ListingOptions; path: string; defaultSort: ListingSort; sorts: ListingSort[];
  heading: string; intro?: ReactNode; extra?: Record<string, string>; empty: ReactNode; emptyFiltered?: ReactNode;
}) {
  const href = (change: Partial<ListingFilters>) => path + listingQuery({ ...filters, page: 1, ...change }, extra);
  const filtered = isFiltered(filters);
  const labels = new Map(listing.facets.flatMap((f) => f.values.map((v) => [`${f.group}:${v.value}`, v.label])));
  const chips = [
    ...Object.entries(filters.values).flatMap(([group, chosen]) =>
      chosen.map((value) => ({
        label: labels.get(`${group}:${value}`) ?? value,
        href: href({ values: { ...filters.values, [group]: chosen.filter((v) => v !== value) } }),
      }))
    ),
    ...(filters.minPaise !== null ? [{ label: `From ₹${filters.minPaise / 100}`, href: href({ minPaise: null }) }] : []),
    ...(filters.maxPaise !== null ? [{ label: `To ₹${filters.maxPaise / 100}`, href: href({ maxPaise: null }) }] : []),
    ...(filters.inStock ? [{ label: "In stock", href: href({ inStock: false }) }] : []),
    ...(filters.onSale ? [{ label: "Reduced price", href: href({ onSale: false }) }] : []),
  ];
  const design = globals.design ?? "fashion";
  const thing = design === "food" ? ["dish", "dishes"] : ["product", "products"];
  const clear = href({ values: {}, minPaise: null, maxPaise: null, inStock: false, onSale: false });
  const fields = <FilterFields listing={listing} filters={filters} options={options} hidden={extra} />;
  const sidebar = options.filterLayout === "sidebar" && listing.unfiltered > 0;
  const pageHref = (page: number) => href({ page });
  const shownTo = Math.min(listing.total, listing.page * Math.ceil(listing.total / listing.pages));

  return (
    <Container className="pb-16">
      <div className={clsx({ minimal: "max-w-2xl py-12 md:py-20", bold: "py-6 md:py-10 [&_h1]:!text-[clamp(3rem,11vw,9rem)] [&_h1]:!leading-[0.9]", food: "py-6 text-center" }[design as string] ?? "py-4 md:py-6")}>
        <Heading level={1} size={design === "minimal" ? "xl" : "lg"}>{heading}</Heading>
        {intro}
      </div>
      {listing.unfiltered > 0 && (
        <div className="flex items-center justify-between gap-4 border-y border-(--c-border)">
          <div className={clsx(sidebar && "lg:hidden")}>
            <FilterDrawer count={chips.length} total={listing.total} action={path}>{fields}</FilterDrawer>
          </div>
          <p role="status" className="text-xs text-(--c-muted)">{listing.total} {thing[listing.total === 1 ? 0 : 1]}</p>
          <SortSelect value={filters.sort ?? defaultSort} options={sorts.map((value) => ({ value, label: SORT_LABELS[value] }))} hrefs={Object.fromEntries(sorts.map((s) => [s, href({ sort: s === defaultSort ? null : s })]))} />
        </div>
      )}
      {chips.length > 0 && (
        <ul aria-label="Chosen filters" className="flex flex-wrap items-center gap-2 pt-4">
          {chips.map((chip) => (
            <li key={chip.href}>
              <Link href={chip.href} scroll={false} aria-label={`Remove filter ${chip.label}`} className="inline-flex min-h-9 items-center gap-2 border border-(--c-border) px-3 text-xs">
                {chip.label} <span aria-hidden>×</span>
              </Link>
            </li>
          ))}
          <li><Link href={clear} scroll={false} className="inline-flex min-h-9 items-center px-2 text-xs underline">Clear all</Link></li>
        </ul>
      )}
      <div className={clsx("pt-6", sidebar && "lg:grid lg:grid-cols-[15rem_1fr] lg:gap-10")}>
        {sidebar && <aside className="max-lg:hidden"><FilterSidebar action={path}>{fields}</FilterSidebar></aside>}
        <div>
          {listing.products.length > 0 ? (
            <>
              {listing.page > 1 && (
                <p className="pb-6 text-center text-xs">
                  <Link href={pageHref(listing.page - 1)} rel="prev" className="underline">Show earlier products</Link>
                </p>
              )}
              <ProductGrid key={listingQuery(filters)} id={LIST_ID} products={listing.products} globals={globals} columns={options.columnsDesktop} mobileColumns={options.columnsMobile} />
              {listing.page < listing.pages && options.pagination === "load_more" && (
                <LoadMore key={listingQuery(filters)} href={pageHref(listing.page + 1)} listId={LIST_ID} remaining={listing.total - shownTo} />
              )}
              {listing.pages > 1 && options.pagination === "numbered" && (
                <nav aria-label="Pages" className="mt-10 flex flex-wrap justify-center gap-1 text-xs">
                  {Array.from({ length: listing.pages }, (_, i) => i + 1)
                    .filter((n) => n === 1 || n === listing.pages || Math.abs(n - listing.page) <= 2)
                    .map((n, i, all) => (
                      <span key={n} className="flex items-center">
                        {i > 0 && n - all[i - 1] > 1 && <span aria-hidden className="px-1">…</span>}
                        <Link href={pageHref(n)} aria-label={`Page ${n}`} aria-current={n === listing.page ? "page" : undefined} className={clsx("flex h-11 min-w-11 items-center justify-center", n === listing.page && "border border-(--c-text)")}>{n}</Link>
                      </span>
                    ))}
                </nav>
              )}
            </>
          ) : listing.total > 0 ? (
            <div className="py-20 text-center">
              <p>There are no more products here.</p>
              <Link href={pageHref(1)} className="mt-4 inline-block underline">Go to the first page</Link>
            </div>
          ) : filtered && listing.unfiltered > 0 ? (
            <div className="py-20 text-center">
              {emptyFiltered ?? <p>No products match your filters.</p>}
              <Link href={clear} className="mt-4 inline-block underline">Clear all filters</Link>
            </div>
          ) : (
            empty
          )}
        </div>
      </div>
    </Container>
  );
}
