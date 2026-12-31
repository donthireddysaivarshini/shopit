import Link from "next/link";
import { hasValue, specText } from "@/components/storefront/spec-sheet";
import { requireSectionedStore } from "@/components/storefront/theme-listing";
import { MAX_COMPARE } from "@/lib/catalog/compare";
import { findProductCards } from "@/lib/catalog/product-cards";
import { fieldsFor, parseCustomFieldValues } from "@/lib/custom-fields";
import { prisma } from "@/lib/db";
import { formatPaise } from "@/lib/money";
import { PRIVATE_PAGE } from "@/lib/storefront-seo";
import { storefrontPath } from "@/lib/storefront-url";
import { RemoveCompared } from "@/templates/shared/card-client";
import { Container, Heading, Photo, PhotoPlaceholder, Stars } from "@/templates/shared/ui";

export const metadata = { ...PRIVATE_PAGE, title: "Compare products" };

/** Products side by side. Rows where they differ are marked; a product without a value says so. */
export default async function ComparePage({ params, searchParams }: { params: Promise<{ subdomain: string }>; searchParams: Promise<{ ids?: string | string[] }> }) {
  const [{ subdomain }, query] = await Promise.all([params, searchParams]);
  const store = await requireSectionedStore(subdomain);
  const ids = [...new Set(String([query.ids].flat()[0] ?? "").split(",").filter((id) => /^[A-Za-z0-9_-]{1,40}$/.test(id)))].slice(0, MAX_COMPARE);
  const [found, rows, definitions] = ids.length === 0 ? [[], [], []] : await Promise.all([
    findProductCards(store.id, subdomain, { where: { id: { in: ids } }, take: MAX_COMPARE }),
    prisma.product.findMany({ where: { id: { in: ids }, storeId: store.id }, select: { id: true, customFields: true, category: { select: { id: true, parentId: true } } } }),
    prisma.customFieldDefinition.findMany({ where: { storeId: store.id, scope: "PRODUCT" }, orderBy: { sortOrder: "asc" } }),
  ]);
  const products = found.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id));
  const all = storefrontPath(subdomain, "/products");
  if (products.length === 0) {
    return (
      <Container className="py-16 text-center">
        <Heading level={1} size="lg">Compare products</Heading>
        <p className="mx-auto mt-4 max-w-md">Tick “Compare” on up to {MAX_COMPARE} products. You see them side by side here.</p>
        <Link href={all} className="mt-6 inline-flex min-h-11 items-center underline underline-offset-4">See all products</Link>
      </Container>
    );
  }
  const valuesOf = new Map(rows.map((r) => [r.id, { fields: new Set(fieldsFor(definitions, r.category).map((d) => d.id)), values: parseCustomFieldValues(r.customFields) }]));
  const cell = (id: string, d: (typeof definitions)[number]) => {
    const own = valuesOf.get(id);
    return own?.fields.has(d.id) && hasValue(own.values[d.key]) ? specText(d, own.values[d.key]) : null;
  };
  const lines: { key: string; group: string; label: string; cells: (string | null)[] }[] = [
    { key: "brand", group: "General", label: "Brand", cells: products.map((p) => p.brand) },
    { key: "stock", group: "General", label: "Availability", cells: products.map((p) => (p.launchAt ? "Not on sale yet" : p.inStock ? "In stock" : "Sold out")) },
    ...definitions.map((d) => ({ key: d.id, group: d.groupName || "General", label: d.label, cells: products.map((p) => cell(p.id, d)) })),
  ].filter((l) => l.cells.some(Boolean));
  const groups = [...new Set(lines.map((l) => l.group))];
  const without = (id: string) => `${storefrontPath(subdomain, "/compare")}?ids=${products.filter((p) => p.id !== id).map((p) => p.id).join(",")}`;
  return (
    <Container className="py-8 md:py-12">
      <Heading level={1} size="lg" className="mb-6">Compare products</Heading>
      <div className="relative overflow-x-auto" tabIndex={0} role="group" aria-label="Comparison">
        <table className="w-full table-fixed border-collapse text-left text-[0.95em]" style={{ minWidth: `${9 + products.length * 11}rem` }}>
          <thead>
            <tr>
              <td className="w-36" />
              {products.map((p) => (
                <th key={p.id} scope="col" className="p-3 align-top font-normal">
                  {p.images[0] ? <Photo image={p.images[0]} alt="" sizes="20vw" className="aspect-square w-full rounded-(--r-corner)" /> : <PhotoPlaceholder className="aspect-square w-full" />}
                  <Link href={p.href} className="mt-3 block font-semibold underline-offset-4 hover:underline">{p.name}</Link>
                  {p.rating && <span className="mt-1 block text-xs"><Stars value={p.rating.average} label={`${p.rating.average.toFixed(1)} of 5 stars`} /> ({p.rating.count})</span>}
                  <span className="mt-1 block text-[1.1em] font-semibold">{p.hasPriceRange && "From "}{formatPaise(p.priceInPaise)}</span>
                  <RemoveCompared productId={p.id} name={p.name} href={without(p.id)} />
                </th>
              ))}
            </tr>
          </thead>
          {groups.map((group) => (
            <tbody key={group}>
              <tr><th scope="colgroup" colSpan={products.length + 1} className="bg-(--c-surface) px-3 py-2 text-left font-semibold">{group}</th></tr>
              {lines.filter((l) => l.group === group).map((line) => {
                const differs = new Set(line.cells).size > 1;
                return (
                  <tr key={line.key} className="border-t border-(--c-border)">
                    <th scope="row" className="p-3 align-top font-normal text-(--c-muted)">{line.label}</th>
                    {line.cells.map((value, i) => <td key={products[i].id} className={differs ? "p-3 align-top font-semibold" : "p-3 align-top"}>{value ?? <span className="font-normal text-(--c-muted)">Not stated</span>}</td>)}
                  </tr>
                );
              })}
            </tbody>
          ))}
        </table>
      </div>
      {products.length > 1 && <p className="mt-4 text-xs text-(--c-muted)">Bold values are different between the products.</p>}
    </Container>
  );
}
