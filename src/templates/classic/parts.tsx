import clsx from "clsx";
import type { SectionProps } from "../shared/render";
import { formatPaise } from "@/lib/money";
import { ProductGrid } from "../shared/cards";
import { Band, Container, Heading, Photo, SectionTitle, SmartLink } from "../shared/ui";
import type { budgets, deals, offerHero } from "./sections";

export function OfferHero({ section, leading }: SectionProps<typeof offerHero>) {
  const { settings: s } = section;
  const offers = section.blocks.filter((b) => b.settings.title || b.settings.image);
  return (
    <section data-section={section.id} aria-label={s.heading || "Offers"} className="py-4 md:py-6">
      <Container className={clsx("grid gap-3 md:gap-4", offers.length > 0 && "lg:grid-cols-[2fr_1fr]")}>
        <div className="relative flex min-h-80 overflow-hidden rounded-(--r-corner) bg-(--c-primary) text-(--c-primary-text) md:min-h-112">
          {s.image && <Photo image={s.image} priority sizes="(min-width: 1024px) 66vw, 100vw" className="absolute inset-0 h-full w-full" />}
          {/* The words stand on a plate, so they can be read on every photo. */}
          <div className="relative mt-auto flex w-full max-w-lg flex-col gap-3 bg-(--c-primary) p-6 md:m-6 md:rounded-(--r-corner) md:p-8">
            <Heading level={leading ? 1 : 2} size="lg">{s.heading}</Heading>
            {s.text && <p>{s.text}</p>}
            {s.buttonLink && s.buttonLabel && <SmartLink link={s.buttonLink} className="inline-flex min-h-11 w-fit items-center rounded-(--r-button) bg-(--c-accent) px-6 text-sm font-semibold text-(--c-accent-text)">{s.buttonLabel}</SmartLink>}
          </div>
        </div>
        {offers.length > 0 && (
          <ul className="grid gap-3 sm:grid-cols-2 md:gap-4 lg:grid-cols-1">
            {offers.map(({ id, settings: o }) => {
              const content = (
                <>
                  <span className="flex flex-1 flex-col justify-center gap-1 p-5">
                    <span className="text-[1.15em] font-semibold">{o.title}</span>
                    {o.text && <span className="text-xs text-(--c-muted)">{o.text}</span>}
                    {o.link && <span aria-hidden className="mt-1 text-xs font-medium text-(--c-primary) group-hover:underline">Shop now</span>}
                  </span>
                  {o.image && <Photo image={o.image} alt="" sizes="(min-width: 1024px) 16vw, 25vw" className="h-full w-2/5 object-cover" />}
                </>
              );
              const box = "group flex h-full min-h-36 overflow-hidden rounded-(--r-corner) bg-(--c-surface) text-(--c-text)";
              return <li key={id}>{o.link ? <SmartLink link={o.link} className={box}>{content}</SmartLink> : <div className={box}>{content}</div>}</li>;
            })}
          </ul>
        )}
      </Container>
    </section>
  );
}

export function Deals({ section, globals }: SectionProps<typeof deals>) {
  const { settings: s, products } = section;
  return (
    <Band id={section.id} settings={s} label={s.heading}>
      <SectionTitle heading={s.heading} subheading={s.subheading} link={s.showViewAll ? section.sourceLink : null} linkLabel="All deals" />
      <ProductGrid products={products} globals={globals} />
    </Band>
  );
}

export function Budgets({ section }: SectionProps<typeof budgets>) {
  const { settings: s } = section;
  return (
    <Band id={section.id} settings={s} label={s.heading}>
      <SectionTitle heading={s.heading} subheading={s.subheading} />
      <ul className="grid grid-cols-2 gap-(--gap-grid) md:auto-cols-fr md:grid-flow-col md:grid-cols-none">
        {section.blocks.map((b) => (
          <li key={b.id}>
            <SmartLink link={{ href: `${section.data.catalog}?max=${b.settings.amount}`, newTab: false }} className="flex min-h-24 flex-col items-center justify-center rounded-(--r-corner) border-2 border-(--c-primary) p-4 text-center text-(--c-primary) transition-colors hover:bg-(--c-primary) hover:text-(--c-primary-text)">
              <span className="text-xs">Up to</span><span className="text-[1.6em] font-bold">{formatPaise(b.settings.amount * 100)}</span>
            </SmartLink>
          </li>
        ))}
      </ul>
    </Band>
  );
}
