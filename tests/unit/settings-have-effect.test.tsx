import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

/**
 * Nothing in the editor may only save a value. Free sections are drawn while every read of a setting is
 * written down; settings of whole pages and of the store have to be used by name outside their definition.
 */
vi.mock("next/navigation", () => ({ usePathname: () => "/", useRouter: () => ({}), useSearchParams: () => new URLSearchParams() }));
vi.mock("next/font/local", async () => ({ default: (await import("../lib/fonts-mock")).default }));

// Shows what the browser remembers; here one product.
vi.mock("@/templates/shared/shop-client", async (real) => ({ ...(await real<object>()), RecentlyViewedList: ({ render }: { render: (p: unknown[]) => unknown }) => render([product]) }));

import { defaultSettings } from "@/templates/core/document";
import type { SettingDef } from "@/templates/core/settings";
import type { DesignKey } from "@/templates/core/define";
import { MANIFESTS } from "@/templates/registry";
import type { ThemeGlobals } from "@/templates/shared/globals";
import { Sections } from "@/templates/shared/render";

const image = { url: "/x.webp", alt: "x", width: 100, height: 100, blurDataUrl: null, position: "50% 50%" };
const link = { href: "/products", newTab: false };
const product = { id: "p", name: "P", href: "/p", priceInPaise: 100, mrpInPaise: 200, hasPriceRange: false, inStock: true, isNew: true, isBestSeller: false, images: [image, image], swatches: [], rating: null, categoryId: "c", brand: "B", shortDescription: "S", highlights: [{ label: "Memory", value: "8 GB" }], diet: "Veg", launchAt: null, quickAdd: true };
const other = { ...product, id: "q", name: "Q", diet: "Non-veg", launchAt: "2099-01-01T00:00:00.000Z" };
const data = {
  menu: [{ category: { id: "c", name: "C", href: "/c", image }, description: "D", products: [product, other] }], brands: [{ name: "B", href: "/b", count: 2 }], catalog: "/products",
  ordering: { fresh: true, open: true, text: "Open", delivery: true, pickup: true, prepMinutes: 30, hours: [{ day: "Monday", text: "10 am to 5 pm", today: true }], address: "1 Road", phone: "040", fssai: "" },
};
const filled = (def: SettingDef): unknown => {
  switch (def.type) {
    case "image": return image;
    case "link": return link;
    case "video": return { kind: "youtube", videoId: "dQw4w9WgXcQ" };
    case "category_list": return [{ id: "c", name: "C", href: "/c", image }];
    case "product": return product;
    case "product_list": return [product, other];
    case "collection": return { id: "c", name: "C", href: "/c", description: "D", image };
    case "text": case "textarea": case "richtext": return def.default || "Words";
    default: return def.default;
  }
};
type Def = { type: string; name: string; settings: readonly SettingDef[]; blocks: readonly { type: string; settings: readonly SettingDef[] }[] };
const sectionOf = (key: DesignKey, type: string) => MANIFESTS[key].sections[type] as unknown as Def;
const globalsOf = (key: DesignKey) => ({ ...Object.fromEntries(MANIFESTS[key].globals.map((g) => [g.id, defaultSettings(g.settings)])), design: key }) as unknown as ThemeGlobals;

/** Every choice of every select and both states of every box, one at a time. */
function variants(defs: readonly SettingDef[]): Record<string, unknown>[] {
  const base = Object.fromEntries(defs.map((d) => [d.id, filled(d)]));
  return [base, ...defs.flatMap((d) => (d.type === "select" ? d.options.map((o) => ({ ...base, [d.id]: o.value })) : d.type === "checkbox" ? [{ ...base, [d.id]: !d.default }] : ["image", "link", "text"].includes(d.type) ? [{ ...base, [d.id]: d.type === "text" ? "" : null }] : []))];
}

function readSettings(key: DesignKey, type: string): Set<string> {
  const def = sectionOf(key, type);
  const read = new Set<string>();
  const watch = (values: Record<string, unknown>, prefix: string) => new Proxy(values, { get: (target, key) => (typeof key === "string" && key in target && read.add(prefix + key), target[key as string]) });
  const blockSets = def.blocks.map((b) => ({ type: b.type, sets: variants(b.settings) }));
  for (const [n, settings] of variants(def.settings).entries()) {
    const blocks = blockSets.flatMap(({ type: blockType, sets }) => sets.slice(n === 0 ? 0 : -1).map((s, i) => ({ id: `${blockType}${i}`, type: blockType, settings: watch(s, `${blockType}.`) })));
    const section = { id: "s", type, name: def.name, empty: false, settings: watch(settings, ""), blocks, products: [product], sourceLink: link, data };
    renderToStaticMarkup(<Sections sections={[section as never]} globals={globalsOf(key)} preview={false} promises={["Promise"]} />);
  }
  return read;
}

/** Decide which products are loaded, before anything is drawn (lib/themes/resolve.ts and sections.ts). */
const USED_WHILE_LOADING = ["product_carousel.source", "product_carousel.collection", "product_carousel.products", "product_carousel.limit", "featured_collection_grid.rows", "featured_collection_grid.collection", "testimonials.source", "deals.limit"];

describe.each(Object.keys(MANIFESTS) as DesignKey[])("Every design setting of %s does something", (key) => {
  const places = Object.keys(MANIFESTS[key].sections).map((type) => sectionOf(key, type));
  const free = places.filter((d) => !/_main$/.test(d.type) && !["announcement_bar", "header", "footer", "product_reviews", "related_products"].includes(d.type));

  it.each(free.map((d) => d.type))("%s", (type) => {
    const def = sectionOf(key, type);
    const read = readSettings(key, type);
    const all = [...def.settings.map((s) => s.id), ...def.blocks.flatMap((b) => b.settings.map((s) => `${b.type}.${s.id}`))];
    expect(all.filter((id) => !read.has(id) && !USED_WHILE_LOADING.includes(`${type}.${id}`))).toEqual([]);
  });

  it("settings of the whole store and of main parts are used by name", () => {
    const sources = ["src/templates", "src/components/storefront", "src/lib/themes", "src/lib/storefront-seo.ts", "src/app/storefront"].flatMap((root) =>
      root.endsWith(".ts") ? [root] : readdirSync(root, { recursive: true, encoding: "utf8" }).filter((f) => /\.tsx?$/.test(f) && !/(sections|manifest|globals|section-parts|product-main|header-sections)\.ts$/.test(f)).map((f) => path.join(root, f))
    );
    const code = sources.map((f) => readFileSync(f, "utf8")).join("\n");
    const used = (id: string) => new RegExp(`[.{,]\\s*${id}\\b`).test(code);
    const rest = places.filter((d) => !free.includes(d));
    const ids = [...MANIFESTS[key].globals.flatMap((g) => g.settings.map((s) => `${g.id}.${s.id}`)), ...rest.flatMap((d) => [...d.settings.map((s) => `${d.type}.${s.id}`), ...d.blocks.flatMap((b) => b.settings.map((s) => `${d.type}.${b.type}.${s.id}`))])];
    expect(ids.filter((id) => !used(id.split(".").pop()!))).toEqual([]);
  });
});
