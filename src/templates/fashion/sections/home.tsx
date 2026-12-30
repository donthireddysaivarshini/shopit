import clsx from "clsx";
import {
  Award, Clock, Gift, Hand, Heart, Leaf, Lock, MapPin, Phone, RefreshCw, Scissors, ShieldCheck, Sparkles, Star, Truck, Wallet, type LucideIcon,
} from "lucide-react";
import type { ReactNode } from "react";
import type { SectionOf } from "../../core/define";
import type { IconKey, ResolvedCategory, ResolvedImage } from "../../core/settings";
import type { FashionGlobals } from "../manifest";
import type * as defs from "../sections";
import { Band, ButtonLink, Container, Heading, Photo, PhotoPlaceholder, ProductCard, ProductGrid, RichText, SectionTitle, SmartLink, Stars } from "../ui";
import { NewsletterForm } from "../shop-client";
import { Slides, TimelineTrack } from "./client";

type Props<D> = { section: SectionOf<D>; globals: FashionGlobals; preview: boolean; promises: string[] };

const ICONS: Record<IconKey, LucideIcon> = {
  truck: Truck, refresh: RefreshCw, shield: ShieldCheck, lock: Lock, gift: Gift, heart: Heart, leaf: Leaf, star: Star, sparkles: Sparkles, phone: Phone,
  "map-pin": MapPin, clock: Clock, scissors: Scissors, hand: Hand, wallet: Wallet, award: Award,
};
const JUSTIFY = { left: "items-start text-left", center: "items-center text-center", right: "items-end text-right" } as const;

/** One file for phones and one for computers; the browser loads only the one it shows. */
function TwoPhotos({ desktop, mobile, priority, className }: { desktop: ResolvedImage | null; mobile: ResolvedImage | null; priority?: boolean; className: string }) {
  const [large, small] = [desktop ?? mobile, mobile ?? desktop];
  if (!large || !small) return null;
  if (large.url === small.url) return <Photo image={large} sizes="100vw" priority={priority} className={className} />;
  // The hidden one is "lazy": browsers do not load lazy photos that are not displayed.
  return (
    <>
      <Photo image={small} sizes="100vw" priority={priority} className={clsx(className, "sm:hidden")} />
      <Photo image={large} sizes="100vw" priority={priority} className={clsx(className, "max-sm:hidden")} />
    </>
  );
}

const ASPECT = {
  "4/5": "aspect-4/5", "1/1": "aspect-square", "9/16": "aspect-9/16", "21/9": "sm:aspect-video lg:aspect-21/9", "16/9": "sm:aspect-video", full: "sm:aspect-auto sm:h-[calc(100dvh-7rem)]",
} as const;

export function HeroSlider({ section }: Props<typeof defs.heroSlider>) {
  const { settings } = section;
  const slides = section.blocks.filter(({ settings: s }) => s.desktopImage || s.mobileImage || s.heading);
  const HeadingLevel = (i: number) => (i === 0 ? 1 : 2) as 1 | 2;
  return (
    <section data-section={section.id} aria-label="Highlights">
      <Slides
        autoplay={settings.autoplay}
        seconds={settings.intervalSeconds}
        transition={settings.transition}
        arrows={settings.showArrows}
        indicators={settings.showIndicators}
        pauseOnHover={settings.pauseOnHover}
        className={clsx("w-full", ASPECT[settings.aspectMobile], ASPECT[settings.aspectDesktop])}
        slides={slides.map(({ id, settings: s }, i) => {
          const photo = s.desktopImage || s.mobileImage;
          const wholeLink = s.linkWholeSlide && s.buttonLink;
          return (
            <div key={id} className="absolute inset-0" style={photo ? undefined : { background: "var(--c-primary)" }}>
              <TwoPhotos desktop={s.desktopImage} mobile={s.mobileImage} priority={i === 0} className="absolute inset-0 h-full w-full" />
              {photo && s.heading && <div aria-hidden className="absolute inset-0" style={{ background: s.textColor === "light" ? "#000" : "#fff", opacity: s.overlayOpacity / 100 }} />}
              {wholeLink && !s.buttonLabel && <SmartLink link={s.buttonLink!} label={s.heading || photo?.alt || "Open"} className="absolute inset-0 z-1"><span /></SmartLink>}
              <Container className={clsx("relative flex h-full flex-col justify-end gap-4 pb-16 md:justify-center md:pb-0", JUSTIFY[s.textAlign])}>
                  <div className={clsx("flex max-w-xl flex-col gap-4", JUSTIFY[s.textAlign])} style={{ color: photo ? (s.textColor === "light" ? "#fff" : "#000") : "var(--c-primary-text)" }}>
                    <Heading level={HeadingLevel(i)} size="xl">{s.heading}</Heading>
                    {s.subheading && <p className="text-[1.1em]">{s.subheading}</p>}
                    {s.buttonLabel && s.buttonLink && (
                      <SmartLink
                        link={s.buttonLink}
                        className={clsx(
                          "inline-flex min-h-11 items-center rounded-(--r-button) border border-(--c-accent) bg-(--c-accent) px-7 py-2.5 text-xs font-medium text-(--c-accent-text) [letter-spacing:var(--button-spacing)] [text-transform:var(--button-case)]",
                          wholeLink && "after:absolute after:inset-0"
                        )}
                      >
                        {s.buttonLabel}
                      </SmartLink>
                    )}
                  </div>
              </Container>
            </div>
          );
        })}
      />
    </section>
  );
}

function CategoryTile({ category, round, accent, sizes }: { category: ResolvedCategory; round: string; accent: boolean; sizes: string }) {
  return (
    <SmartLink link={{ href: category.href, newTab: false }} className="group block text-center">
      <span className={clsx("block overflow-hidden", round, accent && "md:border-b-4 md:border-(--mark)")}>
        {category.image ? (
          <Photo image={category.image} alt="" sizes={sizes} className="aspect-square w-full transition-transform duration-500 group-hover:scale-[1.03]" />
        ) : (
          <PhotoPlaceholder className="aspect-square w-full" />
        )}
      </span>
      <span className="mt-3 block text-xs tracking-wide">{category.name}</span>
    </SmartLink>
  );
}

const TILE_COLUMNS = { "3": "md:grid-cols-3", "4": "md:grid-cols-4", "5": "md:grid-cols-5", "6": "md:grid-cols-6" } as const;

export function CategoryCircles({ section }: Props<typeof defs.categoryCircles>) {
  const { settings: s } = section;
  const phoneRow = s.mobileLayout === "circles";
  const wideRow = s.desktopLayout === "circles";
  return (
    <Band id={section.id} settings={s} label={s.heading}>
      <SectionTitle heading={s.heading} subheading={s.subheading} />
      <ul
        className={clsx(
          phoneRow ? "fashion-snap flex gap-4 overflow-x-auto max-md:-mx-4 max-md:px-4" : "grid grid-cols-2 gap-4",
          wideRow ? "md:flex md:flex-wrap md:justify-center md:gap-8" : clsx("md:grid md:gap-6 md:overflow-visible", TILE_COLUMNS[s.desktopColumns])
        )}
      >
        {s.categories.map((c) => (
          <li key={c.id} className={clsx(phoneRow && "w-25 shrink-0 snap-start md:w-auto md:shrink", wideRow && "md:w-36")}>
            <CategoryTile category={c} round={clsx(phoneRow ? "rounded-full" : "rounded-(--r-corner)", wideRow ? "md:rounded-full" : "md:rounded-(--r-corner)")} accent={s.showAccentBorder && !wideRow} sizes={phoneRow ? "(min-width: 768px) 33vw, 100px" : "(min-width: 768px) 33vw, 50vw"} />
          </li>
        ))}
      </ul>
    </Band>
  );
}

export function EditorialQuote({ section }: Props<typeof defs.editorialQuote>) {
  const { settings: s } = section;
  const rule = s.showRules && <span aria-hidden className="h-px w-10 shrink-0 bg-(--mark) md:w-24" />;
  return (
    <Band id={section.id} settings={s}>
      <blockquote className="flex items-center justify-center gap-4 text-center md:gap-8">
        {rule}
        <p className="max-w-3xl font-(family-name:--font-quote) text-[clamp(1.4rem,3.4vw,2.25rem)] leading-snug text-balance">{s.quote}</p>
        {rule}
      </blockquote>
    </Band>
  );
}

export function ProductCarousel({ section, globals }: Props<typeof defs.productCarousel>) {
  const { settings: s, products } = section;
  return (
    <Band id={section.id} settings={s} label={s.heading}>
      <SectionTitle heading={s.heading} subheading={s.subheading} link={s.showViewAll ? section.sourceLink : null} linkLabel={s.viewAllLabel} />
      {s.layout === "grid" ? (
        <ProductGrid products={products} globals={globals} />
      ) : (
        <ul className="fashion-snap -mx-4 flex gap-(--gap-grid) overflow-x-auto px-4 md:mx-0 md:px-0" tabIndex={0} aria-label={s.heading || "Products"}>
          {products.map((product) => (
            <li key={product.id} className="w-[42%] shrink-0 snap-start sm:w-[35%] md:w-[calc(25%-var(--gap-grid)*0.75)]">
              <ProductCard product={product} globals={globals} sizes="(min-width: 768px) 25vw, 42vw" />
            </li>
          ))}
        </ul>
      )}
    </Band>
  );
}

export function FeaturedCollectionGrid({ section, globals }: Props<typeof defs.featuredCollectionGrid>) {
  const { settings: s, products } = section;
  const heading = s.heading || s.collection?.name || "";
  return (
    <Band id={section.id} settings={s} label={heading}>
      <SectionTitle heading={heading} subheading={s.showDescription ? (s.collection?.description ?? "") : ""} link={s.showViewAll ? section.sourceLink : null} linkLabel="View all" />
      <ProductGrid products={products} globals={globals} columns={s.columns} />
    </Band>
  );
}

export function BrandStory({ section, globals }: Props<typeof defs.brandStory>) {
  const { settings: s } = section;
  return (
    <Band id={section.id} settings={s} wide label={s.heading}>
      {(s.eyebrow || s.heading) && (
        <Container className="mb-8 text-center">
          {s.eyebrow && <p className="mb-2 text-[11px] tracking-[0.2em] text-(--quiet) uppercase">{s.eyebrow}</p>}
          <Heading size="lg">{s.heading}</Heading>
        </Container>
      )}
      {s.image && (
        <div className="overflow-hidden">
          <Photo image={s.image} sizes="100vw" className={clsx("aspect-4/5 w-full md:aspect-21/9", s.parallax && globals.layout.animations && "fashion-parallax")} />
        </div>
      )}
      <Container className="mt-10 space-y-12">
        {section.blocks.filter((b) => b.settings.quote || b.settings.text).map((block, i) => (
          <div key={block.id} className="grid items-center gap-6 md:grid-cols-2 md:gap-16">
            {block.settings.quote && (
              <blockquote className={clsx("font-(family-name:--font-logo) text-[clamp(1.5rem,3vw,2.25rem)] leading-snug italic", i % 2 === 1 && "md:order-2")}>
                <span aria-hidden className="block h-8 text-6xl leading-none text-(--mark)">“</span>
                {block.settings.quote}
              </blockquote>
            )}
            {(block.settings.label || block.settings.text) && (
              <div className={clsx(!block.settings.quote && "md:col-span-2 md:mx-auto md:max-w-2xl md:text-center")}>
                {block.settings.label && <p className="mb-3 text-[11px] tracking-[0.2em] uppercase">{block.settings.label}</p>}
                <p className="leading-relaxed whitespace-pre-line text-(--quiet)">{block.settings.text}</p>
              </div>
            )}
          </div>
        ))}
        <div className="text-center empty:hidden">
          <ButtonLink link={s.buttonLink} label={s.buttonLabel} globals={globals} scheme={s.colorScheme} />
        </div>
      </Container>
    </Band>
  );
}

export function BrandTimeline({ section }: Props<typeof defs.brandTimeline>) {
  const { settings: s } = section;
  const stages = section.blocks.filter((b) => b.settings.title || b.settings.text);
  return (
    <Band id={section.id} settings={s} label={s.heading}>
      <div className="mb-10 text-center">
        {s.eyebrow && <p className="mb-2 text-[11px] tracking-[0.2em] text-(--quiet) uppercase">{s.eyebrow}</p>}
        <Heading size="lg">{s.heading}</Heading>
      </div>
      <TimelineTrack>
        {stages.map((stage, i) => (
          <li key={stage.id} data-stage className={clsx("group/stage relative md:w-1/2", i % 2 === 0 ? "md:pr-12 md:text-right" : "md:ml-auto md:pl-12")}>
            <span aria-hidden className={clsx("absolute top-1 -left-[37px] h-2.5 w-2.5 rounded-full bg-(--mark) transition-all duration-500 group-data-[lit=no]/stage:bg-(--line) group-data-[lit=yes]/stage:scale-150", i % 2 === 0 ? "md:-right-[5px] md:left-auto" : "md:-left-[5px]")} />
            <p className="text-[11px] tracking-[0.2em] text-(--quiet) uppercase">
              {s.stageLabel} {String(i + 1).padStart(2, "0")}
            </p>
            <Heading level={3} size="sm" className="mt-1">{stage.settings.title}</Heading>
            <p className="mt-2 whitespace-pre-line text-(--quiet)">{stage.settings.text}</p>
          </li>
        ))}
      </TimelineTrack>
    </Band>
  );
}

export function Testimonials({ section }: Props<typeof defs.testimonials>) {
  const { settings: s } = section;
  const quotes = section.blocks.filter((b) => b.settings.quote);
  const row = s.layout === "carousel" || quotes.length > 3;
  return (
    <Band id={section.id} settings={s} label={s.heading}>
      <div className="mb-10 text-center">
        {s.eyebrow && <p className="mb-2 text-[11px] tracking-[0.2em] text-(--quiet) uppercase">{s.eyebrow}</p>}
        <Heading size="lg">{s.heading}</Heading>
      </div>
      <ul className={row ? "fashion-snap flex gap-6 overflow-x-auto" : "flex flex-wrap justify-center gap-6"} {...(row ? { tabIndex: 0, "aria-label": s.heading || "Customer quotes" } : {})}>
        {quotes.map(({ id, settings: q }) => (
          <li key={id} className={clsx("flex flex-col gap-4 border border-(--line) p-6", row ? "w-[85%] shrink-0 snap-start sm:w-[45%] lg:w-[31%]" : "w-full md:max-w-sm md:flex-1")}>
            {s.showRating && <Stars value={q.rating} label={`${q.rating} of 5 stars`} />}
            <blockquote className="flex-1 leading-relaxed whitespace-pre-line">{q.quote}</blockquote>
            {q.name && (
              <p className="flex items-center gap-3 text-xs">
                {s.showPhoto && (q.photo
                  ? <Photo image={q.photo} alt="" sizes="40px" className="h-10 w-10 rounded-full" />
                  : <span aria-hidden className="flex h-10 w-10 items-center justify-center rounded-full bg-(--mark) font-(family-name:--font-logo) text-base text-(--bg)">{[...q.name.trim()][0]?.toUpperCase()}</span>)}
                <span>
                  <span className="block font-medium">{q.name}</span>
                  <span className="text-(--quiet)">{[q.location, "verified" in q && q.verified && "verified buyer"].filter(Boolean).join(", ")}</span>
                </span>
              </p>
            )}
          </li>
        ))}
      </ul>
    </Band>
  );
}

const TILES = { "2": "md:grid-cols-2", "3": "md:grid-cols-3", "4": "md:grid-cols-4", mosaic: "md:grid-cols-3" } as const;

export function CollectionTiles({ section }: Props<typeof defs.collectionTiles>) {
  const { settings: s } = section;
  return (
    <Band id={section.id} settings={s} label={s.heading}>
      <SectionTitle heading={s.heading} subheading={s.subheading} />
      <ul className={clsx("grid grid-cols-2 gap-(--gap-grid)", TILES[s.layout])}>
        {section.blocks.filter((b) => b.settings.image).map(({ id, settings: tile }, i) => {
          const large = s.layout === "mosaic" && i === 0;
          const content = (
            <>
              <Photo image={tile.image!} sizes={large ? "(min-width: 768px) 66vw, 100vw" : "(min-width: 768px) 33vw, 50vw"} className="h-full w-full transition-transform duration-500 group-hover:scale-[1.03]" />
              {tile.title && <span className="absolute inset-x-0 bottom-0 bg-linear-to-t from-black/70 to-transparent p-4 pt-12 font-medium text-white">{tile.title}</span>}
            </>
          );
          const className = "group relative block h-full overflow-hidden rounded-(--r-corner)";
          return (
            <li key={id} className={large ? "col-span-2 aspect-square md:row-span-2" : "aspect-3/4"}>
              {tile.link ? <SmartLink link={tile.link} label={tile.title || tile.image!.alt || undefined} className={className}>{content}</SmartLink> : <div className={className}>{content}</div>}
            </li>
          );
        })}
      </ul>
    </Band>
  );
}

const BANNER_HEIGHT = { small: "min-h-52", medium: "min-h-80 md:min-h-96", large: "min-h-112 md:min-h-144" } as const;

export function PromoBanner({ section, globals }: Props<typeof defs.promoBanner>) {
  const { settings: s } = section;
  const photo = s.image || s.mobileImage;
  return (
    <Band id={section.id} settings={{ ...s, paddingTop: "none", paddingBottom: "none" }} wide label={s.heading}>
      <div className={clsx("relative flex", BANNER_HEIGHT[s.height])}>
        <TwoPhotos desktop={s.image} mobile={s.mobileImage} className="absolute inset-0 h-full w-full" />
        {photo && s.heading && <div aria-hidden className="absolute inset-0 bg-black" style={{ opacity: s.overlayOpacity / 100 }} />}
        <Container className={clsx("relative flex flex-col justify-center gap-4 py-12", JUSTIFY[s.textAlign])}>
          <div className={clsx("flex max-w-2xl flex-col gap-4", JUSTIFY[s.textAlign])} style={photo ? { color: "#fff" } : undefined}>
            <Heading size="lg">{s.heading}</Heading>
            {s.text && <p className="text-[1.05em]">{s.text}</p>}
            <ButtonLink link={s.buttonLink} label={s.buttonLabel} globals={globals} scheme={photo ? "photo" : s.colorScheme} />
          </div>
        </Container>
      </div>
    </Band>
  );
}

export function ImageWithText({ section, globals }: Props<typeof defs.imageWithText>) {
  const { settings: s } = section;
  return (
    <Band id={section.id} settings={s} label={s.heading}>
      <div className={clsx("grid items-center gap-8 md:gap-16", s.image && "md:grid-cols-2")}>
        {s.image && <Photo image={s.image} sizes="(min-width: 768px) 50vw, 100vw" className={clsx("aspect-4/5 w-full rounded-(--r-corner)", s.imageSide === "right" && "md:order-2")} />}
        <div className="space-y-5">
          <Heading size="lg">{s.heading}</Heading>
          {s.text && <RichText text={s.text} />}
          <ButtonLink link={s.buttonLink} label={s.buttonLabel} globals={globals} scheme={s.colorScheme} />
        </div>
      </div>
    </Band>
  );
}

function IconRow({ items }: { items: { key: string; icon: IconKey; title: string; text: string }[] }) {
  return (
    <ul className="grid grid-cols-2 gap-6 text-center md:flex md:flex-wrap md:justify-center md:gap-10">
      {items.map(({ key, icon, title, text }) => {
        const Icon = ICONS[icon];
        return (
          <li key={key} className="md:max-w-60 md:min-w-44 md:flex-1">
            <Icon aria-hidden strokeWidth={1.4} className="mx-auto mb-3 h-6 w-6" />
            <p className="text-xs font-medium">{title}</p>
            {text && <p className="mt-1 text-xs text-(--quiet)">{text}</p>}
          </li>
        );
      })}
    </ul>
  );
}

export function WhyChooseUs({ section }: Props<typeof defs.whyChooseUs>) {
  const { settings: s } = section;
  return (
    <Band id={section.id} settings={s} label={s.heading}>
      {(s.heading || s.subheading) && (
        <div className="mb-8 text-center">
          <Heading>{s.heading}</Heading>
          {s.subheading && <p className="mt-2 text-(--quiet)">{s.subheading}</p>}
        </div>
      )}
      <IconRow items={section.blocks.filter((b) => b.settings.title).map((b) => ({ key: b.id, ...b.settings }))} />
    </Band>
  );
}

const promiseIcon = (text: string): IconKey => (/delivery on orders/i.test(text) ? "truck" : /cash/i.test(text) ? "wallet" : /payment/i.test(text) ? "lock" : "refresh");

export function TrustBadges({ section, promises }: Props<typeof defs.trustBadges>) {
  const { settings: s } = section;
  const items = [
    ...(s.automatic ? promises.map((title) => ({ key: title, icon: promiseIcon(title), title, text: "" })) : []),
    ...section.blocks.filter((b) => b.settings.title).map((b) => ({ key: b.id, ...b.settings })),
  ];
  if (items.length === 0) return null;
  return (
    <Band id={section.id} settings={s} label="Service">
      <IconRow items={items} />
    </Band>
  );
}

export function VideoSection({ section }: Props<typeof defs.video>) {
  const { settings: s } = section;
  if (!s.video) return null;
  return (
    <Band id={section.id} settings={s} label={s.heading}>
      <SectionTitle heading={s.heading} subheading={s.subheading} />
      <iframe
        src={`https://www.youtube-nocookie.com/embed/${s.video.videoId}`}
        title={s.heading || "Video"}
        loading="lazy"
        allow="encrypted-media; picture-in-picture"
        allowFullScreen
        referrerPolicy="strict-origin-when-cross-origin"
        className="aspect-video w-full border-0"
      />
    </Band>
  );
}

export function RichTextSection({ section }: Props<typeof defs.richText>) {
  const { settings: s } = section;
  return (
    <Band id={section.id} settings={s} label={s.heading}>
      <div className={clsx("mx-auto space-y-5", s.width === "narrow" && "max-w-2xl", { left: "text-left", center: "text-center", right: "text-right" }[s.align])}>
        <Heading>{s.heading}</Heading>
        {s.text && <RichText text={s.text} />}
      </div>
    </Band>
  );
}

export function Newsletter({ section }: Props<typeof defs.newsletter>) {
  const { settings: s } = section;
  return (
    <Band id={section.id} settings={s} label={s.heading}>
      <div className="mx-auto max-w-lg text-center">
        <Heading>{s.heading}</Heading>
        {s.text && <p className="mt-2 text-(--quiet)">{s.text}</p>}
        <div className="mt-6"><NewsletterForm buttonLabel={s.buttonLabel || "Sign up"} successMessage={s.successMessage || "Thank you for signing up."} /></div>
      </div>
    </Band>
  );
}

/** What the team sees in the preview where a section has nothing to show yet. Shoppers never see it. */
export function EmptySection({ id, name }: { id: string; name: string }): ReactNode {
  return (
    <section data-section={id} className="border border-dashed border-(--c-border) bg-(--c-surface) px-4 py-10 text-center text-xs text-(--c-muted)">
      “{name}” has no content yet. Shoppers do not see it.
    </section>
  );
}
