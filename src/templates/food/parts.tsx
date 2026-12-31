import clsx from "clsx";
import { Bike, Clock, MapPin, Phone, Store } from "lucide-react";
import type { SectionProps } from "../shared/render";
import { isVegetarian, ProductGrid } from "../shared/cards";
import { Band, Container, Heading, Photo, SmartLink } from "../shared/ui";
import { MenuFrame } from "./menu-client";
import type { foodHero, menuCard, visitUs } from "./sections";

const line = "inline-flex items-center gap-2";
const icon = { className: "h-4 w-4 shrink-0", "aria-hidden": true } as const;

export function FoodHero({ section, leading }: SectionProps<typeof foodHero>) {
  const { settings: s, data: { ordering: o } } = section;
  return (
    <Band id={section.id} settings={s} wide label={s.heading || "Welcome"}>
      <div className={clsx("mx-auto grid max-w-(--container) items-center", s.image && "md:grid-cols-2")}>
        <div className="flex flex-col items-start gap-5 px-4 py-10 md:px-6 md:py-16 lg:pr-16">
          <Heading level={leading ? 1 : 2} size="xl">{s.heading}</Heading>
          {s.text && <p className="max-w-md text-[1.1em] leading-relaxed text-(--quiet)">{s.text}</p>}
          {s.buttonLabel && <SmartLink link={s.buttonLink ?? { href: "#menu", newTab: false }} className="inline-flex min-h-13 items-center rounded-(--r-button) bg-(--c-primary) px-8 font-semibold text-(--c-primary-text)">{s.buttonLabel}</SmartLink>}
          {s.showStatus && o?.fresh && (
            <ul className="flex flex-wrap gap-x-6 gap-y-2 text-[0.93em]">
              <li className={line}><Clock {...icon} /> {o.text}</li>
              {o.delivery && <li className={line}><Bike {...icon} /> Delivery, about {o.prepMinutes} minutes to cook</li>}
              {o.pickup && <li className={line}><Store {...icon} /> Pickup</li>}
            </ul>
          )}
        </div>
        {s.image && <Photo image={s.image} priority sizes="(min-width: 768px) 50vw, 100vw" className="aspect-5/4 h-full w-full max-md:order-first md:min-h-120 md:rounded-l-[3rem]" />}
      </div>
    </Band>
  );
}

export function MenuCard({ section, globals }: SectionProps<typeof menuCard>) {
  const { settings: s, data } = section;
  const menu = data.menu ?? [];
  const diets = menu.flatMap((m) => m.products.flatMap((p) => (p.diet ? [isVegetarian(p.diet)] : [])));
  const mixed = s.showDietFilter && diets.includes(true) && diets.includes(false);
  return (
    <div id="menu" className="scroll-mt-20">
    <Band id={section.id} settings={{ ...s, animate: false }} wide label={s.heading || "Menu"}>
      <Container className="pb-4"><Heading size="lg">{s.heading}</Heading></Container>
      <MenuFrame categories={menu.map((m) => ({ id: m.category.id, name: m.category.name }))} navigation={s.showNavigation} dietFilter={mixed}>
        {menu.map(({ category, description, products }) => (
          <section key={category.id} id={`menu-${category.id}`} aria-labelledby={`menu-title-${category.id}`} data-has-veg={products.some((p) => p.diet && isVegetarian(p.diet))} className="scroll-mt-40 pt-8">
            <h3 id={`menu-title-${category.id}`} className="font-(family-name:--font-heading) text-[1.5em] font-semibold">{category.name}</h3>
            {s.showDescriptions && description && <p className="mt-1 text-(--quiet)">{description}</p>}
            <div className="mt-4"><ProductGrid products={products} globals={globals} /></div>
          </section>
        ))}
      </MenuFrame>
    </Band>
    </div>
  );
}

export function VisitUs({ section }: SectionProps<typeof visitUs>) {
  const { settings: s, data: { ordering: o } } = section;
  return (
    <Band id={section.id} settings={s} label={s.heading}>
      <div className={clsx("grid items-center gap-10", s.image && "md:grid-cols-2")}>
        {s.image && <Photo image={s.image} sizes="(min-width: 768px) 50vw, 100vw" className="aspect-4/3 w-full rounded-(--r-corner)" />}
        <div className="space-y-5">
          <Heading size="lg">{s.heading}</Heading>
          {s.text && <p className="whitespace-pre-line">{s.text}</p>}
          {o?.address && (
            <p className="flex items-start gap-2"><MapPin {...icon} className="mt-1 h-4 w-4 shrink-0" />
              <span>{o.address}{s.showMap && <><br /><a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(o.address)}`} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-9 items-center underline underline-offset-4">Show on the map</a></>}</span>
            </p>
          )}
          {o?.phone && <p><a href={`tel:${o.phone.replace(/[^\d+]/g, "")}`} className={clsx(line, "min-h-9 underline-offset-4 hover:underline")}><Phone {...icon} /> {o.phone}</a></p>}
          {s.showHours && o?.fresh && (
            <dl className="grid max-w-sm grid-cols-[auto_1fr] gap-x-8 gap-y-1.5 border-t border-(--line) pt-4">
              {o.hours.map((h) => <div key={h.day} className={clsx("contents", h.today && "font-semibold")}><dt>{h.day}</dt><dd>{h.text || "Closed"}</dd></div>)}
            </dl>
          )}
        </div>
      </div>
    </Band>
  );
}
