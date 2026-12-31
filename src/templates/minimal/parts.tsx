import clsx from "clsx";
import { formatPaise } from "@/lib/money";
import type { SectionProps } from "../shared/render";
import { Band, Container, Heading, Photo, RichText, SmartLink } from "../shared/ui";
import type { imagePair, leadImage, objectStory } from "./sections";

const quietLink = "inline-flex min-h-11 items-center underline decoration-1 underline-offset-8 hover:decoration-2";

export function LeadImage({ section, leading }: SectionProps<typeof leadImage>) {
  const { settings: s } = section;
  const photo = s.image ?? s.mobileImage;
  return (
    <Band id={section.id} settings={s} wide label={s.heading}>
      {photo && (
        <picture>
          {s.mobileImage && <source media="(max-width: 639px)" srcSet={s.mobileImage.url} />}
          <Photo image={photo} priority sizes="100vw" className={clsx("w-full", s.mobileImage ? "aspect-4/5 sm:aspect-5/3 lg:aspect-21/9" : "aspect-5/4 sm:aspect-5/3 lg:aspect-21/9")} />
        </picture>
      )}
      <Container className="grid gap-6 pt-8 pb-4 md:grid-cols-[1.2fr_1fr] md:gap-16 md:pt-12">
        <Heading level={leading ? 1 : 2} size="xl">{s.heading}</Heading>
        <div className="max-w-md space-y-3 md:pt-3">
          {s.text && <p className="leading-relaxed text-(--quiet)">{s.text}</p>}
          {s.buttonLabel && s.buttonLink && <SmartLink link={s.buttonLink} className={quietLink}>{s.buttonLabel}</SmartLink>}
        </div>
      </Container>
    </Band>
  );
}

export function ObjectStory({ section }: SectionProps<typeof objectStory>) {
  const { settings: s } = section;
  const product = s.product;
  if (!product) return null;
  const photo = s.image ?? product.images[0];
  const heading = s.heading || product.name;
  return (
    <Band id={section.id} settings={s} label={heading}>
      <div className="grid items-end gap-10 md:grid-cols-12">
        {photo && <Photo image={photo} sizes="(min-width: 768px) 58vw, 100vw" className={clsx("aspect-4/5 w-full rounded-(--r-corner) md:col-span-7", s.imageSide === "right" && "md:order-2")} />}
        <div className={clsx("space-y-5 md:col-span-4", s.imageSide === "left" ? "md:col-start-9" : "md:col-start-1")}>
          {s.eyebrow && <p className="text-xs text-(--quiet)">{s.eyebrow}</p>}
          <Heading size="lg">{heading}</Heading>
          {s.text ? <RichText text={s.text} className="space-y-4 leading-relaxed text-(--quiet)" /> : product.shortDescription && <p className="leading-relaxed text-(--quiet)">{product.shortDescription}</p>}
          <p>{product.hasPriceRange && "From "}{formatPaise(product.priceInPaise)}</p>
          <SmartLink link={{ href: product.href, newTab: false }} className={quietLink}>{s.buttonLabel || "See it"}<span className="sr-only">: {product.name}</span></SmartLink>
        </div>
      </div>
    </Band>
  );
}

export function ImagePair({ section }: SectionProps<typeof imagePair>) {
  const { settings: s } = section;
  const pictures = section.blocks.filter((b) => b.settings.image);
  return (
    <Band id={section.id} settings={s}>
      <ul className={clsx("grid gap-10 md:gap-16", pictures.length > 1 && (s.imageSide === "left" ? "md:grid-cols-[1.6fr_1fr]" : "md:grid-cols-[1fr_1.6fr]"))}>
        {pictures.map(({ id, settings: p }, i) => {
          const content = <><Photo image={p.image!} sizes="(min-width: 768px) 55vw, 100vw" className="w-full rounded-(--r-corner)" />{p.caption && <span className="mt-4 block max-w-sm text-[0.95em] leading-relaxed text-(--quiet)">{p.caption}</span>}</>;
          return <li key={id} className={clsx(i === 1 && "md:pt-40")}>{p.link ? <SmartLink link={p.link} label={p.caption || p.image!.alt || "Open"} className="block">{content}</SmartLink> : content}</li>;
        })}
      </ul>
    </Band>
  );
}
