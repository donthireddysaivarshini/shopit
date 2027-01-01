import type { Metadata } from "next";
import { notFound, permanentRedirect } from "next/navigation";
import Link from "next/link";
import type { ReactNode } from "react";
import { BreadcrumbLd } from "@/components/storefront/theme-listing";
import { TrackOnOpen } from "@/components/storefront/track-event";
import { launchWords } from "@/lib/catalog/launch";
import { toChoiceGroups } from "@/lib/catalog/choices";
import { termsFor, termsText } from "@/lib/orders/return-terms";
import { readServingTimes, servedText } from "@/lib/ordering/hours";
import { hasValue, Highlights, specGroups, SpecSheet, specText } from "@/components/storefront/spec-sheet";
import { DietMark } from "@/templates/shared/cards";
import { ProductSpecs } from "@/components/storefront/product-specs";
import { WriteReviewLink } from "@/components/storefront/write-review-link";
import { toResolvedImage } from "@/lib/catalog/product-cards";
import { loadProductPage, loadRelated, type ProductPageData } from "@/lib/catalog/product-page";
import { fieldsFor, parseCustomFieldValues } from "@/lib/custom-fields";
import { readOrderingSettings, readReturnSettings } from "@/lib/store-settings";
import { canCheckDelivery } from "@/lib/shipping/delivery";
import { prisma } from "@/lib/db";
import { reviewsAreOn } from "@/lib/review-service";
import { safeJsonLd } from "@/lib/seo";
import type { getStoreByParam } from "@/lib/store-resolution";
import { getCanonicalOrigin, pageMetadata, plainExcerpt } from "@/lib/storefront-seo";
import { storefrontPath } from "@/lib/storefront-url";
import { loadThemePage } from "@/lib/themes/page";
import type { DesignKey, SectionOf } from "@/templates/core/define";
import { Breadcrumb } from "@/templates/shared/listing";
import { ProductMain, SizeGuide } from "@/templates/shared/product-client";
import { Sections } from "@/templates/shared/render";
import type * as defs from "@/templates/shared/sections";
import { Band, buttonClass, Container, Heading, Photo, RichText, Stars } from "@/templates/shared/ui";
import { ProductGrid } from "@/templates/shared/cards";

type Store = NonNullable<Awaited<ReturnType<typeof getStoreByParam>>>;
const REVIEWS_PER_PAGE = 10;
/** Shown in their own part of the page, not in the table of details. */
const CARE_KEYS = ["fabric", "care_instructions"];

export async function themeProductMetadata(store: Store, slug: string): Promise<Metadata> {
  const data = await loadProductPage(store.id, slug, 0);
  if (!data) return {};
  const { product, photos } = data;
  return pageMetadata({
    title: product.seoTitle || product.name,
    description: product.seoDescription || product.shortDescription || plainExcerpt(product.description),
    path: `/products/${product.slug}`,
    image: photos[0]?.url,
  });
}

function productLd(store: Store, data: ProductPageData, url: string) {
  const { product, photos, purchase, rating } = data;
  const offers = purchase.single ? [purchase.single] : purchase.variants;
  const prices = offers.map((o) => o.priceInPaise / 100);
  const availability = `https://schema.org/${offers.some((o) => o.canBuy) ? "InStock" : "OutOfStock"}`;
  return {
    "@context": "https://schema.org",
    "@type": "Product",
    name: product.name,
    description: plainExcerpt(product.description, 500),
    image: photos.slice(0, 5).map((p) => (p.url.startsWith("/") ? new URL(p.url, url).href : p.url)),
    url,
    ...(product.sku ? { sku: product.sku } : {}),
    brand: { "@type": "Brand", name: product.brand || store.name },
    ...(rating ? { aggregateRating: { "@type": "AggregateRating", ratingValue: rating.average.toFixed(1), reviewCount: rating.count } } : {}),
    offers:
      new Set(prices).size > 1
        ? { "@type": "AggregateOffer", priceCurrency: "INR", lowPrice: Math.min(...prices).toFixed(2), highPrice: Math.max(...prices).toFixed(2), offerCount: prices.length, availability }
        : { "@type": "Offer", priceCurrency: "INR", price: (prices[0] ?? product.priceInPaise / 100).toFixed(2), availability, url },
  };
}

async function SizeChartContent({ storeId, chart }: { storeId: string; chart: NonNullable<ProductPageData["product"]["sizeChart"]> }) {
  const headers = Array.isArray(chart.headers) ? (chart.headers as string[]) : [];
  const rows = Array.isArray(chart.rows) ? (chart.rows as string[][]) : [];
  const image = chart.imageMediaId ? await prisma.mediaAsset.findFirst({ where: { id: chart.imageMediaId, storeId } }) : null;
  return (
    <>
      <Heading size="sm" className="mb-4">{chart.name}</Heading>
      {image && <Photo image={toResolvedImage(image)} alt={image.alt || `Size guide ${chart.name}`} contain sizes="42rem" className="mb-4 h-auto w-full" />}
      {rows.length > 0 && (
        <div className="overflow-x-auto" tabIndex={0} role="group" aria-label={chart.name}>
          <table className="w-full text-left text-xs">
            <thead><tr>{headers.map((h) => <th key={h} scope="col" className="border-b border-(--c-text) px-3 py-2 font-medium">{h}</th>)}</tr></thead>
            <tbody>
              {rows.map((row, i) => (
                <tr key={i} className="border-b border-(--c-border)">
                  {row.map((cell, n) => (n === 0 ? <th key={n} scope="row" className="px-3 py-2 font-medium">{cell}</th> : <td key={n} className="px-3 py-2">{cell}</td>))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {chart.notes && <p className="mt-4 text-xs whitespace-pre-line text-(--c-muted)">{chart.notes}</p>}
    </>
  );
}

/** Wide screens have room: the parts stand open below each other, with links to jump to them. */
function OpenParts({ items }: { items: { id: string; title: string; content: ReactNode }[] }) {
  if (items.length === 0) return null;
  return (
    <div className="mt-12 md:mt-16">
      {items.length > 1 && (
        <nav aria-label="On this page" className="theme-snap flex gap-6 overflow-x-auto border-b border-(--c-border)">
          {items.map((item) => <a key={item.id} href={`#part-${item.id}`} className="flex min-h-11 shrink-0 items-center text-sm font-medium underline-offset-8 hover:underline">{item.title}</a>)}
        </nav>
      )}
      {items.map((item) => (
        <section key={item.id} id={`part-${item.id}`} aria-labelledby={`part-title-${item.id}`} className="scroll-mt-40 border-b border-(--c-border) py-8 last:border-0">
          <h2 id={`part-title-${item.id}`} className="mb-4 font-(family-name:--font-heading) text-[1.35em] font-semibold">{item.title}</h2>
          <div className="max-w-4xl text-[0.98em]">{item.content}</div>
        </section>
      ))}
    </div>
  );
}

/** One open at a time: elements with the same name close each other, without any script. */
function Accordion({ items }: { items: { id: string; title: string; content: ReactNode }[] }) {
  return (
    <div className="border-t border-(--c-border)">
      {items.map((item, i) => (
        <details key={item.id} name="product-details" open={i === 0} className="border-b border-(--c-border)">
          <summary className="flex min-h-12 cursor-pointer items-center text-xs font-medium">{item.title}</summary>
          <div className="pb-5 text-[0.95em]">{item.content}</div>
        </details>
      ))}
    </div>
  );
}

async function detailItems(store: Store, param: string, data: ProductPageData, blocks: SectionOf<typeof defs.productMain>["blocks"]) {
  const { product } = data;
  const types = new Set(blocks.map((b) => b.type as string));
  const [all, policies] = await Promise.all([
    prisma.customFieldDefinition.findMany({ where: { storeId: store.id, scope: "PRODUCT" }, orderBy: { sortOrder: "asc" } }),
    prisma.policyPage.findMany({ where: { storeId: store.id, isPublished: true, slug: { in: ["shipping-policy", "refund-policy", "return-policy"] } } }),
  ]);
  const returnRules = readReturnSettings(store.settings);
  const values = parseCustomFieldValues(product.customFields);
  const definitions = fieldsFor(all, product.category);
  const care = CARE_KEYS.flatMap((key) => {
    const definition = definitions.find((d) => d.key === key);
    return definition && values[key] ? [{ label: definition.label, text: String(values[key]) }] : [];
  });
  // Care has its own part only in the template for clothes.
  const specs = definitions.filter((d) => !(types.has("fabric_care") && CARE_KEYS.includes(d.key)));
  const inOwnPart = types.has("specs") || types.has("facts");
  const hasSpecs = specs.some((d) => values[d.key] !== undefined && values[d.key] !== "" && values[d.key] !== false);

  const items = await Promise.all(
    (blocks as (typeof blocks[number] | { id: string; type: "specs" | "facts"; settings: { title: string } })[]).map(async (block): Promise<{ id: string; title: string; content: ReactNode } | null> => {
      switch (block.type) {
        case "description":
          return {
            id: block.id, title: block.settings.title || "Product details",
            content: (
              <>
                <RichText text={product.description} />
                {hasSpecs && !inOwnPart && <ProductSpecs definitions={specs} values={product.customFields} className="mt-5 grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-xs" />}
                {product.countryOfOrigin && <p className="mt-4 text-xs text-(--c-muted)">Country of origin: {product.countryOfOrigin}</p>}
              </>
            ),
          };
        case "fabric_care":
          return care.length === 0 ? null : {
            id: block.id, title: block.settings.title || "Fabric & care",
            content: <dl className="space-y-3">{care.map((c) => <div key={c.label}><dt className="text-xs text-(--c-muted)">{c.label}</dt><dd className="whitespace-pre-line">{c.text}</dd></div>)}</dl>,
          };
        case "specs": {
          const groups = specGroups(specs, product.customFields);
          return groups.length === 0 ? null : { id: block.id, title: block.settings.title || "Specifications", content: <SpecSheet groups={groups} /> };
        }
        case "facts": {
          const rows = specs.filter((d) => hasValue(values[d.key]));
          return rows.length === 0 ? null : {
            id: block.id, title: block.settings.title || "Good to know",
            content: (
              <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2">
                {rows.map((d) => <div key={d.id} className="contents"><dt className="text-(--c-muted)">{d.label}</dt><dd>{d.key === "dietary" ? <DietMark diet={String(values[d.key])} withText /> : specText(d, values[d.key])}</dd></div>)}
              </dl>
            ),
          };
        }
        case "shipping_returns":
          // What the settings really allow, the product's own note, and the start of the store's policies. Never a fixed promise (AC-TPL-03).
          return {
            id: block.id, title: block.settings.title,
            content: (
              <ul className="space-y-4">
                <li className="space-y-1">
                  {termsText(termsFor(returnRules, product.isReturnable), returnRules.enabled).map((t) => <p key={t}>{t}</p>)}
                  {returnRules.conditions && (returnRules.enabled || returnRules.exchangeEnabled) && <p className="whitespace-pre-line">{returnRules.conditions}</p>}
                </li>
                {product.shippingReturnsNote && <li><RichText text={product.shippingReturnsNote} /></li>}
                {policies.map((p) => (
                  <li key={p.id}>
                    <p>{plainExcerpt(p.contentMd, 220)}</p>
                    <Link href={storefrontPath(param, `/policies/${p.slug}`)} className="text-xs underline underline-offset-2">Read the {p.title.toLowerCase()}</Link>
                  </li>
                ))}
              </ul>
            ),
          };
        case "text":
          return block.settings.title && block.settings.text ? { id: block.id, title: block.settings.title, content: <RichText text={block.settings.text} /> } : null;
        case "page": {
          const slug = block.settings.page?.href.split("/pages/")[1];
          const page = slug ? await prisma.page.findFirst({ where: { storeId: store.id, slug, isPublished: true } }) : null;
          return page ? { id: block.id, title: block.settings.title || page.title, content: <RichText text={page.contentMd} /> } : null;
        }
      }
    })
  );
  const highlights = definitions.filter((d) => d.isHighlight && hasValue(values[d.key])).map((d) => ({ label: d.label, value: specText(d, values[d.key]) }));
  return { highlights, diet: typeof values.dietary === "string" ? values.dietary : "", items: [
    ...items.filter((x) => x !== null),
    ...(product.faqs.length > 0
      ? [{ id: "faqs", title: "Questions and answers", content: <dl className="space-y-4">{product.faqs.map((f) => <div key={f.id}><dt className="font-medium">{f.question}</dt><dd className="mt-1 whitespace-pre-line text-(--c-muted)">{f.answer}</dd></div>)}</dl> }]
      : []),
  ] };
}

async function Reviews({ section, storeId, param, slug, productId, rating, page, path }: { section: SectionOf<typeof defs.productReviews>; storeId: string; param: string; slug: string; productId: string; rating: ProductPageData["rating"]; page: number; path: string }) {
  if (!(await reviewsAreOn(storeId))) return null;
  if (!rating) {
    return (
      <Band id={section.id} settings={section.settings} label={section.settings.heading}>
        <div id="reviews" className="space-y-3">
          <Heading>{section.settings.heading}</Heading>
          <p className="text-sm">No reviews yet. Did you buy this?</p>
          <WriteReviewLink param={param} slug={slug} />
        </div>
      </Band>
    );
  }
  const pages = Math.ceil(rating.count / REVIEWS_PER_PAGE);
  const current = Math.min(page, pages);
  const reviews = await prisma.review.findMany({ where: { storeId, productId, status: "APPROVED" }, include: { media: { orderBy: { position: "asc" }, include: { media: { select: { url: true } } } } }, orderBy: [{ isFeatured: "desc" }, { createdAt: "desc" }, { id: "asc" }], skip: (current - 1) * REVIEWS_PER_PAGE, take: REVIEWS_PER_PAGE });
  const { settings: s } = section;
  return (
    <Band id={section.id} settings={s} label={s.heading}>
      <div id="reviews" className="grid gap-10 md:grid-cols-[18rem_1fr]">
        <div>
          <Heading>{s.heading}</Heading>
          <p className="mt-4 flex items-center gap-3"><span className="text-3xl">{rating.average.toFixed(1)}</span> <Stars value={rating.average} label={`${rating.average.toFixed(1)} of 5 stars`} /></p>
          <p className="text-xs text-(--quiet)">{rating.count} {rating.count === 1 ? "review" : "reviews"}</p>
          <ul className="mt-4 space-y-1.5 text-xs">
            {[5, 4, 3, 2, 1].map((stars) => {
              const count = rating.byStars[stars] ?? 0;
              return (
                <li key={stars} className="flex items-center gap-3">
                  <span className="w-14">{stars} {stars === 1 ? "star" : "stars"}</span>
                  <span aria-hidden className="h-1.5 flex-1 bg-(--line)"><span className="block h-full bg-(--mark)" style={{ width: `${(count / rating.count) * 100}%` }} /></span>
                  <span className="w-6 text-right">{count}</span>
                </li>
              );
            })}
          </ul>
          <WriteReviewLink param={param} slug={slug} />
        </div>
        <div>
          <ul className="divide-y divide-(--line)">
            {reviews.map((r) => (
              <li key={r.id} className="py-5 first:pt-0">
                <Stars value={r.rating} label={`${r.rating} of 5 stars`} />
                {r.title && <p className="mt-2 font-medium">{r.title}</p>}
                <p className="mt-2 whitespace-pre-line">{r.comment}</p>
                {r.media.length > 0 && (
                  <ul className="mt-3 flex flex-wrap gap-2">
                    {r.media.map((m, i) => (
                      <li key={m.id}><a href={m.media.url} target="_blank" rel="noopener">
                        {/* eslint-disable-next-line @next/next/no-img-element -- a small photo from a buyer, already resized */}
                        <img src={m.media.url} alt={`Photo ${i + 1} from ${r.authorName}`} loading="lazy" className="size-20 object-cover" />
                      </a></li>
                    ))}
                  </ul>
                )}
                <p className="mt-2 text-xs text-(--quiet)">
                  {r.authorName}{r.authorLocation && `, ${r.authorLocation}`}{r.isVerifiedBuyer && ", verified buyer"}, <time dateTime={r.createdAt.toISOString()}>{r.createdAt.toLocaleDateString("en-IN", { dateStyle: "medium", timeZone: "Asia/Kolkata" })}</time>
                </p>
                {r.merchantReply && <div className="mt-3 border-l border-(--line) pl-4"><p className="text-xs font-medium">Answer from the store</p><p className="mt-1 whitespace-pre-line">{r.merchantReply}</p></div>}
              </li>
            ))}
          </ul>
          {pages > 1 && (
            <nav aria-label="Review pages" className="mt-4 flex items-center gap-5 text-xs">
              {current > 1 && <Link href={`${path}?reviews=${current - 1}#reviews`} className="underline">Newer reviews</Link>}
              <span>Page {current} of {pages}</span>
              {current < pages && <Link href={`${path}?reviews=${current + 1}#reviews`} className="underline">Older reviews</Link>}
            </nav>
          )}
        </div>
      </div>
    </Band>
  );
}

const H1: Record<DesignKey, string> = {
  fashion: "font-(family-name:--font-quote) text-[clamp(1.25rem,2.2vw,1.6rem)] leading-snug",
  classic: "text-[clamp(1.3rem,2vw,1.6rem)] leading-snug font-semibold",
  minimal: "text-[clamp(1.75rem,3vw,2.5rem)] leading-tight",
  bold: "font-(family-name:--font-heading) text-[clamp(2.75rem,8vw,7rem)] leading-[0.9] uppercase",
  food: "font-(family-name:--font-heading) text-[clamp(1.6rem,3vw,2.2rem)] leading-tight font-semibold",
  electronics: "font-(family-name:--font-heading) text-[clamp(1.5rem,2.6vw,2.1rem)] leading-tight font-semibold",
};

export async function ThemeProductPage({ store, param, slug, searchParams }: { store: Store; param: string; slug: string; searchParams: Record<string, string | string[] | undefined> }) {
  const { sections, ...theme } = await loadThemePage(store, param, "product");
  const main = sections.find((s) => s.type === "product_main") as unknown as SectionOf<typeof defs.productMain>;
  const s = main.settings;
  const data = await loadProductPage(store.id, slug, s.lowStockThreshold);
  if (!data) {
    const moved = await prisma.slugRedirect.findUnique({ where: { storeId_entityType_oldSlug: { storeId: store.id, entityType: "PRODUCT", oldSlug: slug } } });
    if (moved) permanentRedirect(storefrontPath(param, `/products/${moved.newSlug}`));
    notFound();
  }
  const { product, photos, purchase, rating } = data;
  const relatedSection = sections.find((x) => x.type === "related_products") as unknown as SectionOf<typeof defs.relatedProducts> | undefined;
  const [origin, tax, details, related, checksDelivery] = await Promise.all([
    getCanonicalOrigin(store),
    prisma.taxSettings.findUnique({ where: { storeId: store.id }, select: { pricesIncludeTax: true } }),
    detailItems(store, param, data, main.blocks),
    relatedSection ? loadRelated(store.id, param, product, relatedSection.settings.limit) : [],
    canCheckDelivery(store.id, readOrderingSettings(store.settings)),
  ]);
  const path = storefrontPath(param, `/products/${product.slug}`);
  const toCategory = (c: { name: string; slug: string }) => ({ name: c.name, href: storefrontPath(param, `/category/${c.slug}`) });
  const crumbs = [
    { name: "Home", href: storefrontPath(param) },
    ...(product.category?.isVisible ? [...(product.category.parent?.isVisible ? [toCategory(product.category.parent)] : []), toCategory(product.category)] : []),
    { name: product.name, href: path },
  ];
  const first = (key: string) => [searchParams[key]].flat()[0];
  const design = theme.globals.design ?? "fashion";
  const open = design === "classic" || design === "electronics";
  const launchAt = product.launchAt && product.launchAt > new Date() ? product.launchAt.toISOString() : null;
  const times = readServingTimes(product.servingTimes);
  const reviewsSection = sections.find((x) => x.type === "product_reviews") as unknown as SectionOf<typeof defs.productReviews> | undefined;

  return (
    <div data-full-width>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJsonLd(productLd(store, data, `${origin}/products/${product.slug}`)) }} />
      <BreadcrumbLd origin={origin} items={crumbs} />
      <TrackOnOpen event={{ type: "product_viewed", item: { id: product.id, name: product.name, brand: product.brand, category: product.category?.name, priceInPaise: product.priceInPaise, quantity: 1 } }} />
      <Sections
        sections={sections}
        {...theme}
        exclude={product.id}
        main={{
          product_main: (
            <Container className="pb-16">
              <Breadcrumb items={crumbs} />
              <ProductMain
                // Another product, or new stock after an order: start again with fresh data.
                key={product.id}
                productId={product.id}
                name={product.name}
                photos={photos}
                videoUrl={data.video?.url ?? null}
                purchase={purchase}
                wantedVariantId={first("variant") ?? null}
                taxIncluded={tax?.pricesIncludeTax ?? true}
                pincodeUrl={checksDelivery ? storefrontPath(param, "/api/pincode") : null}
                paths={{ cart: storefrontPath(param, "/cart"), checkout: storefrontPath(param, "/checkout") }}
                buttonClassName={buttonClass(theme.globals.buttons.style)}
                settings={{
                  galleryLayout: s.galleryLayout, imageFit: s.imageFit, enableZoom: s.enableZoom, stickyGallery: s.stickyGallery, showSku: s.showSku, showQuantity: s.showQuantity,
                  showBuyNow: s.showBuyNow, showWishlist: s.showWishlist, showShare: s.showShare, showPincodeCheck: s.showPincodeCheck, stickyAddToCartMobile: s.stickyAddToCartMobile,
                }}
                sizeGuide={product.sizeChart && <SizeGuide><SizeChartContent storeId={store.id} chart={product.sizeChart} /></SizeGuide>}
                head={
                  <div>
                    {design === "food" && details.diet && <p className="mb-2"><DietMark diet={details.diet} withText /></p>}
                    {product.brand && <p className="mb-1 text-xs text-(--c-muted)">{product.brand}</p>}
                    <h1 className={H1[design]}>{product.name}</h1>
                    {s.showRatingSummary && rating && (
                      <a href="#reviews" className="mt-2 inline-flex min-h-8 items-center gap-2 text-xs">
                        <Stars value={rating.average} label={`${rating.average.toFixed(1)} of 5 stars`} /> {rating.count} {rating.count === 1 ? "review" : "reviews"}
                      </a>
                    )}
                    {product.shortDescription && <p className="mt-2 text-(--c-muted)">{product.shortDescription}</p>}
                  </div>
                }
                design={design}
                groups={toChoiceGroups(product.modifierGroups)}
                launchAt={launchAt}
                launchText={launchAt ? launchWords(new Date(launchAt)) : ""}
                servedText={times && servedText(times)}
                returnText={!product.isReturnable && readReturnSettings(store.settings).enabled ? "This product cannot be returned." : null}
                highlights={design === "fashion" ? null : <Highlights rows={details.highlights} />}
                details={open ? null : <Accordion items={details.items} />}
                below={open ? <OpenParts items={details.items} /> : null}
              />
            </Container>
          ),
          product_reviews: reviewsSection && <Reviews section={reviewsSection} storeId={store.id} param={param} slug={product.slug} productId={product.id} rating={rating} page={Math.max(1, Math.floor(Number(first("reviews"))) || 1)} path={path} />,
          related_products: relatedSection && related.length > 0 && (
            <Band id={relatedSection.id} settings={relatedSection.settings} label={relatedSection.settings.heading}>
              <Heading className="mb-6">{relatedSection.settings.heading}</Heading>
              <ProductGrid products={related} globals={theme.globals} />
            </Band>
          ),
        }}
      />
    </div>
  );
}
