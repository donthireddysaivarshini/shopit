import clsx from "clsx";
import { formatPaise } from "@/lib/money";
import type { ResolvedImage, ResolvedLink } from "../core/settings";
import { Countdown, NotifyMe } from "../shared/card-client";
import { schemeStyle } from "../shared/css";
import type { SectionProps } from "../shared/render";
import { Band, buttonClass, Photo, SmartLink } from "../shared/ui";
import type { campaign, launch, splitCampaign, ticker } from "./sections";

const huge = "font-(family-name:--font-heading) leading-[0.9] text-balance uppercase";
const block = "inline-flex min-h-13 items-center px-8 font-(family-name:--font-heading) text-lg uppercase transition-transform hover:-translate-y-0.5 motion-reduce:transform-none";

function Action({ link, label, second = false }: { link: ResolvedLink | null; label: string; second?: boolean }) {
  return link && label ? <SmartLink link={link} className={clsx(block, second ? "bg-white text-black" : "bg-(--c-primary) text-(--c-primary-text)")}>{label}</SmartLink> : null;
}

function Screen({ image, mobileImage, priority = false, sizes }: { image: ResolvedImage | null; mobileImage?: ResolvedImage | null; priority?: boolean; sizes: string }) {
  const photo = image ?? mobileImage;
  if (!photo) return null;
  return (
    <picture>
      {mobileImage && <source media="(max-width: 639px)" srcSet={mobileImage.url} />}
      <Photo image={photo} priority={priority} sizes={sizes} className="absolute inset-0 h-full w-full" />
    </picture>
  );
}

export function Campaign({ section, leading }: SectionProps<typeof campaign>) {
  const { settings: s } = section;
  const photo = s.image ?? s.mobileImage;
  const Title = leading ? "h1" : "h2";
  return (
    <section data-section={section.id} aria-label={s.heading || "Campaign"} className={clsx("relative flex min-h-[78svh] items-end overflow-hidden", photo ? "text-white" : "bg-(--c-accent) text-(--c-accent-text)")}>
      <Screen image={s.image} mobileImage={s.mobileImage} priority sizes="100vw" />
      {photo && <div aria-hidden className="absolute inset-0 bg-black" style={{ opacity: s.overlayOpacity / 100 }} />}
      {/* The lower edge is always dark enough for white words. */}
      {photo && <div aria-hidden className="absolute inset-x-0 bottom-0 h-3/4 bg-linear-to-t from-black/75 to-transparent" />}
      <div className="relative mx-auto w-full max-w-(--container) space-y-6 px-4 pt-32 pb-10 md:px-6 md:pb-14">
        {s.heading && <Title className={clsx(huge, "text-[clamp(3.25rem,13vw,11rem)]")}>{s.heading}</Title>}
        <div className="flex flex-wrap items-end justify-between gap-6">
          {s.text && <p className="max-w-lg text-[1.15em]">{s.text}</p>}
          <div className="flex flex-wrap gap-3"><Action link={s.buttonLink} label={s.buttonLabel} /><Action second link={s.secondLink} label={s.secondLabel} /></div>
        </div>
      </div>
    </section>
  );
}

export function Ticker({ section, globals }: SectionProps<typeof ticker>) {
  const { settings: s } = section;
  const words = Array.from({ length: 8 }, (_, i) => <span key={i} className="px-6">{s.text}</span>);
  return (
    <section data-section={section.id} style={schemeStyle(s.colorScheme)} className="overflow-hidden py-3">
      <p className="sr-only">{s.text}</p>
      <div aria-hidden className={clsx("theme-ticker flex w-max font-(family-name:--font-heading) text-2xl whitespace-nowrap uppercase md:text-4xl", s.speed === "fast" && "theme-ticker-fast", !globals.layout.animations && "!animate-none")}>{words}{words}</div>
    </section>
  );
}

const moment = new Intl.DateTimeFormat("en-IN", { weekday: "long", day: "numeric", month: "long", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });

export function Launch({ section, globals }: SectionProps<typeof launch>) {
  const { settings: s } = section;
  const product = s.product;
  if (!product) return null;
  const photo = s.image ?? product.images[0];
  // On a band in the main colour a filled button takes the colours of the words.
  const button = buttonClass(globals.buttons.style, "min-h-13 px-8 !border-(--fg) !bg-(--fg) !text-(--bg)");
  return (
    <Band id={section.id} settings={s} wide label={product.name}>
      <div className="grid md:grid-cols-2">
        {photo && <Photo image={photo} sizes="(min-width: 768px) 50vw, 100vw" className="aspect-square h-full w-full md:aspect-auto md:min-h-144" />}
        <div className="flex flex-col justify-center gap-6 px-4 py-12 md:px-12">
          {s.eyebrow && <p className="w-fit bg-(--c-primary) px-3 py-1 font-(family-name:--font-heading) text-lg text-(--c-primary-text) uppercase">{s.eyebrow}</p>}
          <h2 className={clsx(huge, "text-[clamp(2.5rem,7vw,6rem)]")}>{product.name}</h2>
          {(s.text || product.shortDescription) && <p className="max-w-md">{s.text || product.shortDescription}</p>}
          <p className="text-xl font-semibold">{product.hasPriceRange && "From "}{formatPaise(product.priceInPaise)}</p>
          {product.launchAt ? (
            <>
              <Countdown to={product.launchAt} className="font-(family-name:--font-heading) text-xl uppercase" />
              <p className="text-sm">On sale from {moment.format(new Date(product.launchAt))}. You can buy it on this page as soon as the clock is at zero.</p>
              <div className="max-w-md"><NotifyMe productId={product.id} label="Get one email when it starts" buttonClassName={button} /></div>
            </>
          ) : null}
          <SmartLink link={{ href: product.href, newTab: false }} className={clsx(product.launchAt ? "min-h-11 w-fit underline underline-offset-4" : clsx(block, "w-fit bg-(--c-primary) text-(--c-primary-text)"))}>{product.launchAt ? "See all photos" : product.inStock ? "Buy now" : "See the product"}<span className="sr-only">: {product.name}</span></SmartLink>
        </div>
      </div>
    </Band>
  );
}

export function SplitCampaign({ section }: SectionProps<typeof splitCampaign>) {
  const posters = section.blocks.filter((b) => b.settings.image || b.settings.title);
  return (
    <section data-section={section.id} style={schemeStyle(section.settings.colorScheme)} className={clsx("grid gap-(--gap-grid)", posters.length > 1 && "md:grid-cols-2")}>
      {posters.map(({ id, settings: p }) => (
        <div key={id} className={clsx("relative flex min-h-[26rem] items-end overflow-hidden p-5 md:min-h-[38rem] md:p-8", p.image ? "text-white" : "bg-(--c-primary) text-(--c-primary-text)")}>
          <Screen image={p.image} sizes="(min-width: 768px) 50vw, 100vw" />
          {p.image && <div aria-hidden className="absolute inset-x-0 bottom-0 h-2/3 bg-linear-to-t from-black/75 to-transparent" />}
          <div className="relative space-y-4">
            {p.title && <h2 className={clsx(huge, "text-[clamp(2.5rem,6vw,5rem)]")}>{p.title}</h2>}
            {p.link && p.buttonLabel && <SmartLink link={p.link} className={clsx(block, "bg-white text-black after:absolute after:inset-0")}>{p.buttonLabel}{p.title && <span className="sr-only">: {p.title}</span>}</SmartLink>}
          </div>
        </div>
      ))}
    </section>
  );
}
