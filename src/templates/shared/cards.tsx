import clsx from "clsx";
import Link from "next/link";
import type { ReactNode } from "react";
import { formatPaise, percentOff } from "@/lib/money";
import type { DesignKey } from "../core/define";
import type { ProductCardData } from "../core/settings";
import { CompareToggle, QuickAdd } from "./card-client";
import type { ThemeGlobals } from "./globals";
import { WishlistHeart } from "./shop-client";
import { Photo, PhotoPlaceholder, Stars } from "./ui";

/**
 * One card per template. They show the same facts and follow the same settings of the merchant
 * (photo shape, badges, stars, heart, colour dots), but each is built in its own way.
 */
type CardProps = { product: ProductCardData; globals: ThemeGlobals; sizes?: string };
const SIZES = "(min-width: 1024px) 25vw, (min-width: 768px) 33vw, 50vw";

const launchDay = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" });
type Badge = { text: string; kind: "sold" | "new" | "sale" | "launch" };
function badgeOf(p: ProductCardData): Badge | null {
  const off = percentOff(p.mrpInPaise, p.priceInPaise);
  if (p.launchAt) return { text: `From ${launchDay.format(new Date(p.launchAt))}`, kind: "launch" };
  if (!p.inStock) return { text: "Sold out", kind: "sold" };
  if (p.isNew) return { text: "New", kind: "new" };
  if (p.isBestSeller) return { text: "Bestseller", kind: "sale" };
  return off > 0 ? { text: `${off}% off`, kind: "sale" } : null;
}
const BADGE_COLOURS = {
  sold: { background: "var(--c-text)", color: "var(--c-bg)" }, launch: { background: "var(--c-text)", color: "var(--c-bg)" },
  new: { background: "var(--c-accent)", color: "var(--c-accent-text)" }, sale: { background: "var(--c-sale)", color: "#ffffff" },
} as const;

/** The whole card is the link; its name is the product. */
const CardLink = ({ product, className }: { product: ProductCardData; className?: string }) => (
  <Link href={product.href} className={clsx("after:absolute after:inset-0", className)}>{product.name}</Link>
);

function Price({ product, off = true, className }: { product: ProductCardData; off?: boolean; className?: string }) {
  const percent = percentOff(product.mrpInPaise, product.priceInPaise);
  return (
    <p className={className}>
      <span className="font-medium">{product.hasPriceRange && "From "}{formatPaise(product.priceInPaise)}</span>
      {product.mrpInPaise && (
        <>
          {" "}
          <s className="text-[0.88em] text-(--quiet)"><span className="sr-only">MRP </span>{formatPaise(product.mrpInPaise)}</s>
          {off && percent > 0 && <span className="text-[0.88em] text-(--c-sale)"> {percent}% off</span>}
        </>
      )}
    </p>
  );
}

function Picture({ product, globals, sizes = SIZES, contain = false, className, children }: CardProps & { contain?: boolean; className?: string; children?: ReactNode }) {
  const [first, second] = product.images;
  const swap = second && globals.productCard.secondImageOnHover;
  return (
    <div className={clsx("relative overflow-hidden bg-(--c-surface)", className)} style={{ aspectRatio: globals.productCard.imageRatio }}>
      {first ? <Photo image={first} sizes={sizes} contain={contain} className={clsx("h-full w-full", !product.inStock && !product.launchAt && "opacity-60")} /> : <PhotoPlaceholder className="h-full w-full" />}
      {swap && <Photo image={second} alt="" sizes={sizes} contain={contain} className="absolute inset-0 h-full w-full bg-(--c-surface) opacity-0 transition-opacity duration-300 group-hover:opacity-100 max-md:hidden" />}
      {children}
    </div>
  );
}

function Rating({ product, globals }: CardProps) {
  if (!globals.productCard.showRating || !product.rating) return null;
  return <p className="text-xs text-(--quiet)"><Stars value={product.rating.average} label={`${product.rating.average.toFixed(1)} of 5 stars`} /> ({product.rating.count})</p>;
}

function Dots({ product, globals }: CardProps) {
  if (!globals.productCard.showSwatches || product.swatches.length < 2) return null;
  return (
    <p className="flex items-center gap-1.5">
      <span className="sr-only">Colours: {product.swatches.map((c) => c.name).join(", ")}</span>
      {product.swatches.slice(0, 5).map((c) => <span key={c.name} aria-hidden className="h-3 w-3 rounded-full border border-(--line)" style={{ background: c.hex }} />)}
      {product.swatches.length > 5 && <span aria-hidden className="text-[11px] text-(--quiet)">+{product.swatches.length - 5}</span>}
    </p>
  );
}

const Heart = ({ product, globals }: CardProps) => globals.productCard.showWishlist && <div className="absolute top-1 right-1 z-10"><WishlistHeart productId={product.id} name={product.name} /></div>;

/** Adds at once where nothing has to be chosen, else leads to the product. */
function CardButton({ product, add, choose, className }: { product: ProductCardData; add: string; choose: string; className: string }) {
  if (product.launchAt || !product.inStock) return null;
  // The visible word is short; the name tells people who cannot see the card which product is meant.
  return product.quickAdd
    ? <QuickAdd productId={product.id} name={product.name} label={add} className={clsx("relative z-10", className)} />
    : <Link href={product.href} className={clsx("relative z-10", className)}>{choose}<span className="sr-only">: {product.name}</span></Link>;
}

/** Fashion: the photo sells; everything else is quiet. */
export function FashionCard({ product, globals, sizes = "(min-width: 1024px) 25vw, (min-width: 768px) 33vw, 50vw" }: { product: ProductCardData; globals: ThemeGlobals; sizes?: string }) {
  const card = globals.productCard;
  const off = percentOff(product.mrpInPaise, product.priceInPaise);
  const badge = product.launchAt ? badgeOf(product)!.text : !product.inStock ? "Sold out" : product.isNew ? "New" : product.isBestSeller ? "Bestseller" : off > 0 ? `${off}% off` : null;
  const [first, second] = product.images;
  return (
    <article className="group relative flex h-full flex-col">
      <div className="relative overflow-hidden rounded-(--r-corner) bg-(--c-surface)" style={{ aspectRatio: card.imageRatio }}>
        {first ? (
          <Photo image={first} sizes={sizes} className={clsx("h-full w-full transition-transform duration-500 group-hover:scale-[1.04]", !product.inStock && "opacity-60")} />
        ) : (
          <PhotoPlaceholder className="h-full w-full" />
        )}
        {second && card.secondImageOnHover && <Photo image={second} alt="" sizes={sizes} className="absolute inset-0 h-full w-full opacity-0 transition-opacity duration-300 group-hover:opacity-100 max-md:hidden" />}
        {badge && card.showBadges && (
          <span className="absolute top-0 left-0 px-2 py-1 text-[11px] font-medium" style={!product.inStock ? { background: "var(--c-text)", color: "var(--c-bg)" } : product.isNew ? { background: "var(--c-accent)", color: "var(--c-accent-text)" } : { background: "var(--c-sale)", color: "#ffffff" }}>
            {badge}
          </span>
        )}
      </div>
      <div className="flex flex-1 flex-col gap-1 px-1 pt-3">
        <h3 className="line-clamp-2 text-[0.93em]">
          {/* The whole card is the link; its name is the product. */}
          <Link href={product.href} className="after:absolute after:inset-0">
            {product.name}
          </Link>
        </h3>
        {card.showRating && product.rating && (
          <p className="text-xs text-(--quiet)">
            <Stars value={product.rating.average} label={`${product.rating.average.toFixed(1)} of 5 stars`} /> ({product.rating.count})
          </p>
        )}
        <p className="text-[0.93em]">
          <span className="font-medium">
            {product.hasPriceRange && "From "}
            {formatPaise(product.priceInPaise)}
          </span>
          {product.mrpInPaise && (
            <>
              {" "}
              <s className="text-(--quiet)">
                <span className="sr-only">MRP </span>
                {formatPaise(product.mrpInPaise)}
              </s>
              {off > 0 && <span className="text-(--c-sale)"> {off}% off</span>}
            </>
          )}
        </p>
        {card.showSwatches && product.swatches.length > 1 && (
          <p className="flex items-center gap-1.5 pt-1">
            <span className="sr-only">Colours: {product.swatches.map((c) => c.name).join(", ")}</span>
            {product.swatches.slice(0, 5).map((c) => (
              <span key={c.name} aria-hidden className="h-3 w-3 rounded-full border border-(--line)" style={{ background: c.hex }} />
            ))}
            {product.swatches.length > 5 && <span aria-hidden className="text-[11px] text-(--quiet)">+{product.swatches.length - 5}</span>}
          </p>
        )}
      </div>
      {card.showWishlist && (
        <div className="absolute top-0 right-0 z-10">
          <WishlistHeart productId={product.id} name={product.name} />
        </div>
      )}
    </article>
  );
}

/** Classic: a framed card with everything needed to decide, and a button. */
function ClassicCard({ product, globals, sizes }: CardProps) {
  const badge = globals.productCard.showBadges && badgeOf(product);
  return (
    <article className="group relative flex h-full flex-col rounded-(--r-corner) border border-(--c-border) bg-(--c-bg) p-3 text-(--c-text) transition-shadow hover:shadow-[0_6px_20px_rgb(20_30_50/0.12)]">
      <Picture product={product} globals={globals} sizes={sizes} className="rounded-(--r-corner)" />
      {badge && <span className="absolute top-5 left-5 rounded-(--r-corner) px-2 py-0.5 text-[11px] font-semibold" style={BADGE_COLOURS[badge.kind]}>{badge.text}</span>}
      <Heart product={product} globals={globals} />
      <div className="flex flex-1 flex-col gap-1.5 pt-3">
        {product.brand && <p className="text-xs text-(--c-muted)">{product.brand}</p>}
        <h3 className="line-clamp-2 min-h-[2.6em] text-[0.95em] leading-snug font-medium"><CardLink product={product} /></h3>
        <Rating product={product} globals={globals} />
        <Dots product={product} globals={globals} />
        <Price product={product} className="mt-auto pt-1 text-[1.1em]" />
        <CardButton product={product} add="Add to cart" choose="See options" className="mt-1 flex min-h-10 w-full items-center justify-center rounded-(--r-button) border border-(--c-primary) text-xs font-semibold text-(--c-primary) transition-colors hover:bg-(--c-primary) hover:text-(--c-primary-text) disabled:opacity-60" />
      </div>
    </article>
  );
}

/** Minimal: the object, its name, its price. Nothing competes with the photo. */
function MinimalCard({ product, globals, sizes }: CardProps) {
  const badge = globals.productCard.showBadges && badgeOf(product);
  return (
    <article className="group relative flex h-full flex-col">
      <Picture product={product} globals={globals} sizes={sizes} className="rounded-(--r-corner)" />
      <Heart product={product} globals={globals} />
      <div className="flex items-baseline justify-between gap-4 pt-4">
        <h3 className="text-[1em] leading-snug"><CardLink product={product} className="underline-offset-4 group-hover:underline" /></h3>
        <Price product={product} off={false} className="shrink-0 text-right" />
      </div>
      <div className="flex min-h-5 items-center justify-between gap-4 pt-1 text-xs text-(--quiet)">
        <span>{badge ? badge.text : product.shortDescription}</span>
        <Dots product={product} globals={globals} />
      </div>
      <Rating product={product} globals={globals} />
    </article>
  );
}

/** Bold: a poster. Big capitals, price on a block of colour. */
function BoldCard({ product, globals, sizes }: CardProps) {
  const badge = globals.productCard.showBadges && badgeOf(product);
  return (
    <article className="group relative flex h-full flex-col border-t-4 border-(--fg)">
      <Picture product={product} globals={globals} sizes={sizes}>
        <p className="absolute bottom-0 left-0 bg-(--c-primary) px-3 py-1.5 text-[1.05em] font-semibold text-(--c-primary-text)">{product.hasPriceRange && "From "}{formatPaise(product.priceInPaise)}</p>
        {badge && <span className="absolute top-0 left-0 px-3 py-1.5 font-(family-name:--font-heading) text-base uppercase" style={BADGE_COLOURS[badge.kind]}>{badge.text}</span>}
      </Picture>
      <Heart product={product} globals={globals} />
      <h3 className="pt-3 font-(family-name:--font-heading) text-[1.45em] leading-[1.05] uppercase"><CardLink product={product} className="decoration-4 underline-offset-4 group-hover:underline" /></h3>
      <div className="flex flex-1 flex-wrap items-center gap-x-4 gap-y-1 pt-1.5 text-xs">
        {product.mrpInPaise && <s><span className="sr-only">MRP </span>{formatPaise(product.mrpInPaise)}</s>}
        <Dots product={product} globals={globals} />
        <Rating product={product} globals={globals} />
      </div>
    </article>
  );
}

export const isVegetarian = (diet: string) => /^(veg|vegan)$/i.test(diet);
/** The marks shoppers in India look for first. The word is always there too: colour alone says nothing to some. */
export function DietMark({ diet, withText = false }: { diet: string; withText?: boolean }) {
  const colour = isVegetarian(diet) ? "#0b7a2f" : "#7a3b1d";
  // FSSAI: a green dot, or a brown triangle. Food with egg carries the triangle too; the word says which.
  const meat = !isVegetarian(diet);
  return (
    <span className="inline-flex items-center gap-1.5 text-xs">
      <span role="img" aria-label={withText ? undefined : diet} aria-hidden={withText || undefined} className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-[2px] border-2 bg-white" style={{ borderColor: colour }}>
        {meat ? <span className="h-0 w-0 border-x-[4px] border-b-[7px] border-x-transparent" style={{ borderBottomColor: colour }} /> : <span className="h-1.5 w-1.5 rounded-full" style={{ background: colour }} />}
      </span>
      {withText && diet}
    </span>
  );
}

/** Food: words on the left, plate on the right, "Add" within reach of the thumb. */
function FoodCard({ product, globals }: CardProps) {
  const badge = globals.productCard.showBadges && badgeOf(product);
  const [photo] = product.images;
  return (
    <article className="group relative flex h-full gap-4 rounded-(--r-corner) border border-(--c-border) bg-(--c-bg) p-4 text-(--c-text)">
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <p className="flex min-h-4 items-center gap-2">
          {product.diet && <DietMark diet={product.diet} />}
          {badge && badge.kind !== "new" && <span className="text-[11px] font-semibold text-(--c-primary)">{badge.text}</span>}
        </p>
        <h3 className="text-[1.08em] leading-snug font-semibold"><CardLink product={product} /></h3>
        <Price product={product} />
        <Rating product={product} globals={globals} />
        {product.shortDescription && <p className="line-clamp-2 text-xs leading-relaxed text-(--c-muted)">{product.shortDescription}</p>}
      </div>
      <div className={clsx("relative w-28 shrink-0 sm:w-32", photo ? "pb-4" : "flex items-end justify-center")}>
        {photo && <Photo image={photo} sizes="8rem" className={clsx("aspect-square w-full rounded-(--r-corner)", !product.inStock && "opacity-50 grayscale")} />}
        <CardButton product={product} add="Add" choose="Choose" className="absolute bottom-0 left-1/2 flex min-h-11 min-w-24 -translate-x-1/2 items-center justify-center rounded-(--r-button) border border-(--c-primary) bg-(--c-bg) px-4 text-[13px] font-semibold text-(--c-primary) shadow-sm hover:bg-(--c-primary) hover:text-(--c-primary-text) disabled:opacity-60" />
      </div>
    </article>
  );
}

/** Electronics: the facts that decide, side by side with the price, and a box to compare. */
function ElectronicsCard({ product, globals, sizes }: CardProps) {
  const badge = globals.productCard.showBadges && badgeOf(product);
  return (
    <article className="group relative flex h-full flex-col overflow-hidden rounded-(--r-corner) border border-(--c-border) bg-(--c-bg) text-(--c-text)">
      <Picture product={product} globals={globals} sizes={sizes}>
        {badge && <span className="absolute top-3 left-3 rounded-(--r-corner) px-2 py-0.5 text-[11px] font-semibold" style={BADGE_COLOURS[badge.kind]}>{badge.text}</span>}
      </Picture>
      <Heart product={product} globals={globals} />
      <div className="flex flex-1 flex-col gap-2 p-4">
        {product.brand && <p className="text-xs font-medium text-(--c-primary)">{product.brand}</p>}
        <h3 className="line-clamp-2 leading-snug font-semibold"><CardLink product={product} /></h3>
        <Rating product={product} globals={globals} />
        {product.highlights.length > 0 && (
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 border-t border-(--c-border) pt-2 text-xs">
            {product.highlights.map((h) => <div key={h.label} className="contents"><dt className="text-(--c-muted)">{h.label}</dt><dd className="text-right font-medium">{h.value}</dd></div>)}
          </dl>
        )}
        <Dots product={product} globals={globals} />
        <div className="mt-auto flex flex-wrap items-end justify-between gap-2 pt-2">
          <Price product={product} className="text-[1.15em]" />
          <CompareToggle productId={product.id} name={product.name} className="relative z-10" />
        </div>
      </div>
    </article>
  );
}

const CARDS: Record<DesignKey, (props: CardProps) => ReactNode> = { fashion: FashionCard, classic: ClassicCard, minimal: MinimalCard, bold: BoldCard, food: FoodCard, electronics: ElectronicsCard };

export function ProductCard(props: CardProps) {
  const Card = CARDS[props.globals.design ?? "fashion"];
  return <Card {...props} />;
}

const COLUMNS = { "3": "lg:grid-cols-3", "4": "lg:grid-cols-4", "5": "lg:grid-cols-5" } as const;
/** Dishes are read as a list, so they are wide; the number of columns then means "how dense". */
const DISH_COLUMNS = { "3": "md:grid-cols-2", "4": "md:grid-cols-2 xl:grid-cols-3", "5": "md:grid-cols-2 xl:grid-cols-3" } as const;

export function ProductGrid({ products, globals, columns = "4", mobileColumns = "2", id }: { id?: string; products: ProductCardData[]; globals: ThemeGlobals; columns?: keyof typeof COLUMNS; mobileColumns?: "1" | "2" }) {
  const food = globals.design === "food";
  return (
    <ul id={id} className={clsx("grid gap-x-(--gap-grid)", food ? "grid-cols-1 gap-y-(--gap-grid)" : [globals.design === "classic" || globals.design === "electronics" ? "gap-y-(--gap-grid)" : "gap-y-10", mobileColumns === "1" ? "grid-cols-1" : "grid-cols-2", "md:grid-cols-3"], food ? DISH_COLUMNS[columns] : COLUMNS[columns])}>
      {products.map((product) => (
        <li key={product.id} data-product={product.id} data-veg={product.diet ? isVegetarian(product.diet) : undefined}>
          <ProductCard product={product} globals={globals} />
        </li>
      ))}
    </ul>
  );
}
