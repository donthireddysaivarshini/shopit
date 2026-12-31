import clsx from "clsx";
import { formatPaise } from "@/lib/money";
import type { SectionProps } from "../shared/render";
import { Band, ButtonLink, Heading, Photo, SectionTitle, SmartLink } from "../shared/ui";
import type { brandRow, compareTable, spotlight } from "./sections";

export function Spotlight({ section, globals }: SectionProps<typeof spotlight>) {
  const { settings: s } = section;
  const product = s.product;
  if (!product) return null;
  const photo = s.image ?? product.images[0];
  const heading = s.heading || product.name;
  return (
    <Band id={section.id} settings={s} label={heading}>
      <div className="grid items-center gap-8 md:grid-cols-2 md:gap-14">
        {photo && <Photo image={photo} sizes="(min-width: 768px) 50vw, 100vw" className={clsx("aspect-square w-full rounded-(--r-corner)", s.imageSide === "right" && "md:order-2")} />}
        <div className="space-y-6">
          {s.eyebrow && <p className="text-xs font-medium text-(--mark)">{s.eyebrow}</p>}
          <Heading size="lg">{heading}</Heading>
          {(s.text || product.shortDescription) && <p className="max-w-lg text-(--quiet)">{s.text || product.shortDescription}</p>}
          {product.highlights.length > 0 && (
            <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-(--r-corner) border border-(--line) bg-(--line)">
              {product.highlights.map((h) => <div key={h.label} className="flex flex-col-reverse justify-end bg-(--bg) p-4"><dt className="text-xs text-(--quiet)">{h.label}</dt><dd className="font-(family-name:--font-heading) text-[1.35em] font-semibold">{h.value}</dd></div>)}
            </dl>
          )}
          <div className="flex flex-wrap items-center gap-6">
            <ButtonLink link={{ href: product.href, newTab: false }} label={s.buttonLabel || "See details"} globals={globals} scheme={s.colorScheme} />
            <p className="text-[1.2em] font-semibold">{product.hasPriceRange && "From "}{formatPaise(product.priceInPaise)}</p>
          </div>
        </div>
      </div>
    </Band>
  );
}

export function BrandRow({ section }: SectionProps<typeof brandRow>) {
  const { settings: s, data } = section;
  return (
    <Band id={section.id} settings={s} label={s.heading}>
      <SectionTitle heading={s.heading} subheading={s.subheading} />
      <ul className="grid grid-cols-2 gap-(--gap-grid) sm:grid-cols-3 lg:grid-cols-6">
        {(data.brands ?? []).slice(0, s.limit).map((b) => (
          <li key={b.name}>
            <SmartLink link={{ href: b.href, newTab: false }} className="flex min-h-20 flex-col items-center justify-center rounded-(--r-corner) border border-(--c-border) bg-(--c-bg) p-3 text-center text-(--c-text) hover:border-(--c-primary)">
              <span className="font-(family-name:--font-heading) font-semibold">{b.name}</span><span className="text-xs text-(--c-muted)">{b.count} {b.count === 1 ? "product" : "products"}</span>
            </SmartLink>
          </li>
        ))}
      </ul>
    </Band>
  );
}

export function CompareTable({ section }: SectionProps<typeof compareTable>) {
  const { settings: s } = section;
  const rows = [...new Set(s.products.flatMap((p) => p.highlights.map((h) => h.label)))];
  return (
    <Band id={section.id} settings={s} label={s.heading}>
      <SectionTitle heading={s.heading} subheading={s.subheading} />
      <div className="relative overflow-x-auto" tabIndex={0} role="group" aria-label={s.heading || "Comparison"}>
        <table className="w-full min-w-140 table-fixed text-[0.95em]">
          <thead>
            <tr>
              <td className="w-32 md:w-44" />
              {s.products.map((p) => (
                <th key={p.id} scope="col" className="p-3 text-left align-bottom font-normal">
                  {p.images[0] && <Photo image={p.images[0]} alt="" sizes="20vw" className="mb-3 aspect-square w-full rounded-(--r-corner)" />}
                  <SmartLink link={{ href: p.href, newTab: false }} className="font-semibold underline-offset-4 hover:underline">{p.name}</SmartLink>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            <tr className="border-t border-(--line)"><th scope="row" className="p-3 text-left font-normal text-(--quiet)">Price</th>{s.products.map((p) => <td key={p.id} className="p-3 font-semibold">{p.hasPriceRange && "From "}{formatPaise(p.priceInPaise)}</td>)}</tr>
            {rows.map((label) => (
              <tr key={label} className="border-t border-(--line)"><th scope="row" className="p-3 text-left font-normal text-(--quiet)">{label}</th>{s.products.map((p) => <td key={p.id} className="p-3">{p.highlights.find((h) => h.label === label)?.value ?? <span className="text-(--quiet)">Not stated</span>}</td>)}</tr>
            ))}
          </tbody>
        </table>
      </div>
    </Band>
  );
}
