import type { Prisma } from "@/generated/prisma/client";
import { findProductCards, toResolvedImage } from "@/lib/catalog/product-cards";
import { prisma } from "@/lib/db";
import { formatPaise } from "@/lib/money";
import { loadMenus } from "@/lib/navigation";
import { reviewsAreOn } from "@/lib/review-service";
import { storefrontPath } from "@/lib/storefront-url";
import { loadSectionData } from "@/lib/themes/section-data";
import { placeList } from "@/templates/core/document";
import type { BlockDef, DesignKey, PlaceKey, ProductQuery, ResolvedBlock, ResolvedSection, SectionData, SectionNeed, StoredSettings, TemplateManifest, ThemeDocument } from "@/templates/core/define";
import { buildMenuTree, type MenuTreeNode } from "@/templates/core/menu-tree";
import type { ImageValue, LinkValue, MenuNode, ProductCardData, ResolvedCategory, ResolvedCollection, ResolvedImage, ResolvedLink, SettingDef } from "@/templates/core/settings";

/**
 * Turns a theme document into what the sections show. All ids are collected first and each kind of
 * data is loaded once, always with the id of the store: an id of another store, a deleted product or
 * a hidden page becomes "nothing" and never an error (THEME_CUSTOMIZATION_ARCHITECTURE §9).
 */
export type ThemeStore = { id: string; name: string; freeShippingThresholdInPaise: number };
export type RenderedSection = ResolvedSection & { empty: boolean };

const HANDLE = "handle:";
/** Collections are named by id, or by "handle:<address>" for the ones that every store has. */
const collectionKey = (row: { id: string; slug: string }, keys: Set<string>) => [row.id, `${HANDLE}${row.slug}`].filter((key) => keys.has(key));

const NEWEST: Prisma.ProductOrderByWithRelationInput[] = [{ publishedAt: { sort: "desc", nulls: "last" } }, { id: "asc" }];

export async function resolvePlaces<P extends PlaceKey>(
  manifest: TemplateManifest,
  document: ThemeDocument,
  places: readonly P[],
  context: { store: ThemeStore; subdomainParam: string; preview: boolean }
): Promise<{ globals: Record<string, StoredSettings> & { design: DesignKey }; sections: Record<P, RenderedSection[]> }> {
  const { store, subdomainParam, preview } = context;
  const storeId = store.id;
  const path = (to: string) => storefrontPath(subdomainParam, to);

  // 1. Collect
  const ids = {
    media: new Set<string>(), collections: new Set<string>(), categories: new Set<string>(), products: new Set<string>(),
    pages: new Set<string>(), policies: new Set<string>(), menus: new Set<string>(),
  };
  const collect = (defs: readonly SettingDef[], values: StoredSettings) => {
    for (const def of defs) {
      const value = values[def.id];
      if (value === null || value === undefined || value === "") continue;
      if (def.type === "image") ids.media.add((value as ImageValue).mediaId);
      else if (def.type === "collection") ids.collections.add(value as string);
      else if (def.type === "category") ids.categories.add(value as string);
      else if (def.type === "product") ids.products.add(value as string);
      else if (def.type === "page") ids.pages.add(value as string);
      else if (def.type === "menu") ids.menus.add(value as string);
      else if (def.type === "category_list") (value as string[]).forEach((id) => ids.categories.add(id));
      else if (def.type === "product_list") (value as string[]).forEach((id) => ids.products.add(id));
      else if (def.type === "link") {
        const link = value as LinkValue;
        if (link.kind === "collection") ids.collections.add(link.id);
        if (link.kind === "category") ids.categories.add(link.id);
        if (link.kind === "product") ids.products.add(link.id);
        if (link.kind === "page") ids.pages.add(link.id);
        if (link.kind === "policy") ids.policies.add(link.id);
      }
    }
  };
  const queries = new Map<string, ProductQuery>();
  let wantsDefaultCategories = false;
  let wantsReviews = false;
  const needs = new Set<SectionNeed>();
  for (const group of manifest.globals) collect(group.settings, document.settings[group.id]);
  for (const place of places) {
    for (const section of Object.values(placeList(document, place).sections)) {
      if (section.disabled) continue;
      const def = manifest.sections[section.type];
      collect(def.settings, section.settings);
      for (const block of Object.values(section.blocks ?? {})) collect(def.blocks.find((b: BlockDef) => b.type === block.type)!.settings, block.settings);
      const query = def.products?.(section.settings);
      if (query) {
        queries.set(JSON.stringify(query), query);
        if (query.source === "collection") ids.collections.add(query.collection);
      }
      if (def.defaultCategories && (section.settings.categories as string[]).length === 0) wantsDefaultCategories = true;
      for (const need of def.needs ?? []) needs.add(need);
      if (section.type === "testimonials" && section.settings.source === "reviews") wantsReviews = true;
    }
  }

  // 2. Load, one query for each kind
  const some = <T>(set: Set<string>, load: (list: string[]) => Promise<T[]>): Promise<T[]> => (set.size > 0 ? load([...set]) : Promise.resolve([]));
  const [collections, categories, defaultCategories, productLinks, pages, policies, menus, reviews] = await Promise.all([
    some(ids.collections, (list) =>
      prisma.collection.findMany({
        where: { storeId, isActive: true, OR: [{ id: { in: list } }, { slug: { in: list.filter((k) => k.startsWith(HANDLE)).map((k) => k.slice(HANDLE.length)) } }] },
      })
    ),
    some(ids.categories, (list) => prisma.category.findMany({ where: { storeId, isVisible: true, id: { in: list } } })),
    wantsDefaultCategories
      ? prisma.category.findMany({ where: { storeId, isVisible: true, parentId: null, imageMediaId: { not: null } }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }], take: 12 })
      : [],
    some(ids.products, (list) => findProductCards(storeId, subdomainParam, { where: { id: { in: list } }, take: list.length })),
    some(ids.pages, (list) => prisma.page.findMany({ where: { storeId, isPublished: true, status: "PUBLISHED", id: { in: list } }, select: { id: true, slug: true } })),
    some(ids.policies, (list) => prisma.policyPage.findMany({ where: { storeId, isPublished: true, id: { in: list } }, select: { id: true, slug: true } })),
    loadMenus(storeId, [...ids.menus], subdomainParam),
    wantsReviews && (await reviewsAreOn(storeId))
      ? prisma.review.findMany({ where: { storeId, status: "APPROVED", isFeatured: true }, orderBy: [{ createdAt: "desc" }, { id: "asc" }], take: 12, include: { media: { orderBy: { position: "asc" }, take: 1, include: { media: true } } } })
      : [],
  ]);
  for (const row of [...collections, ...categories, ...defaultCategories]) if (row.imageMediaId) ids.media.add(row.imageMediaId);
  const collectionByKey = new Map(collections.flatMap((c) => collectionKey(c, ids.collections).map((key) => [key, c])));

  const [media, lists, menuCategories] = await Promise.all([
    some(ids.media, (list) => prisma.mediaAsset.findMany({ where: { storeId, id: { in: list } } })),
    Promise.all(
      [...queries].map(async ([key, query]): Promise<[string, ProductCardData[]]> => {
        if (query.source === "manual") return [key, []];
        if (query.source === "collection") {
          const collection = collectionByKey.get(query.collection);
          if (!collection) return [key, []];
          // More than needed: members can be hidden or deleted.
          const memberIds = (
            await prisma.productCollection.findMany({
              where: { collectionId: collection.id, product: { status: "ACTIVE", isActive: true, deletedAt: null } },
              orderBy: { position: "asc" }, take: query.limit, select: { productId: true },
            })
          ).map((m) => m.productId);
          const cards = await findProductCards(storeId, subdomainParam, { where: { id: { in: memberIds } }, take: query.limit });
          return [key, cards.sort((a, b) => memberIds.indexOf(a.id) - memberIds.indexOf(b.id))];
        }
        const where = query.source === "on_sale" ? { mrpInPaise: { gt: prisma.product.fields.priceInPaise } } : query.source === "best_selling" ? { salesCount: { gt: 0 } } : {};
        const orderBy = query.source === "best_selling" ? [{ salesCount: "desc" as const }, ...NEWEST] : NEWEST;
        return [key, await findProductCards(storeId, subdomainParam, { where, orderBy, take: query.limit })];
      })
    ),
    ids.menus.has("main-menu") && !menus.get("main-menu")?.length
      ? prisma.category.findMany({ where: { storeId, isVisible: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }], select: { id: true, name: true, slug: true, parentId: true } })
      : [],
  ]);

  const data: SectionData = needs.size > 0 ? await loadSectionData(storeId, subdomainParam, needs) : {};

  // 3. Replace ids by data
  const mediaById = new Map(media.map((m) => [m.id, m]));
  const cardById = new Map(productLinks.map((p) => [p.id, p]));
  const pageById = new Map(pages.map((p) => [p.id, p.slug]));
  const policyById = new Map(policies.map((p) => [p.id, p.slug]));
  const productsByQuery = new Map(lists);
  const image = (id: string | null, alt?: string, focal?: ImageValue): ResolvedImage | null => {
    const asset = id ? mediaById.get(id) : undefined;
    return asset ? toResolvedImage(asset, alt, focal) : null;
  };
  const toCategory = (c: { id: string; name: string; slug: string; imageMediaId: string | null }): ResolvedCategory => ({
    id: c.id, name: c.name, href: path(`/category/${c.slug}`), image: image(c.imageMediaId, c.name),
  });
  const categoryById = new Map(categories.map((c) => [c.id, toCategory(c)]));
  const toCollection = (key: string): ResolvedCollection | null => {
    const c = collectionByKey.get(key);
    return c ? { id: c.id, name: c.name, href: path(`/collections/${c.slug}`), description: c.description, image: image(c.imageMediaId, c.name) } : null;
  };
  const inside = (to: string | undefined): ResolvedLink | null => (to === undefined ? null : { href: to, newTab: false });
  const toLink = (link: LinkValue | null): ResolvedLink | null => {
    switch (link?.kind) {
      case "home": return inside(path("/"));
      case "all_products": return inside(path("/products"));
      case "search": return inside(path("/search"));
      case "contact": return inside(path("/contact"));
      case "collection": return inside(toCollection(link.id)?.href);
      case "category": return inside(categoryById.get(link.id)?.href);
      case "product": return inside(cardById.get(link.id)?.href);
      case "page": return pageById.has(link.id) ? inside(path(`/pages/${pageById.get(link.id)}`)) : null;
      case "policy": return policyById.has(link.id) ? inside(path(`/policies/${policyById.get(link.id)}`)) : null;
      case "url": return { href: link.url, newTab: link.newTab === true };
      default: return null;
    }
  };
  const toMenu = (handle: string): MenuNode[] => {
    const own = menus.get(handle) ?? [];
    if (own.length > 0 || handle !== "main-menu") return own;
    // Without a menu the shop still needs a way in: its categories.
    const items = menuCategories.map((c, sortOrder) => ({ id: c.id, parentId: c.parentId, label: c.name, url: path(`/category/${c.slug}`), sortOrder }));
    const node = (item: MenuTreeNode): MenuNode => ({ id: item.id, label: item.label, href: item.url, newTab: false, children: item.children.map(node) });
    return buildMenuTree(items, 2).map(node);
  };
  const fill = (text: string) =>
    text
      .replaceAll("{free_shipping_threshold}", formatPaise(store.freeShippingThresholdInPaise))
      .replaceAll("{store_name}", store.name)
      .replaceAll("{year}", String(new Date().getFullYear()));

  const resolveSettings = (defs: readonly SettingDef[], values: StoredSettings): StoredSettings =>
    Object.fromEntries(
      defs.map((def) => {
        const value = values[def.id];
        switch (def.type) {
          case "text": case "textarea": case "richtext": return [def.id, fill(value as string)];
          case "image": { const v = value as ImageValue | null; return [def.id, v ? image(v.mediaId, v.alt, v) : null]; }
          case "link": return [def.id, toLink(value as LinkValue | null)];
          case "collection": return [def.id, value ? toCollection(value as string) : null];
          case "category": return [def.id, categoryById.get(value as string) ?? null];
          case "product": return [def.id, cardById.get(value as string) ?? null];
          case "page": return [def.id, pageById.has(value as string) ? inside(path(`/pages/${pageById.get(value as string)}`)) : null];
          case "menu": return [def.id, value ? toMenu(value as string) : []];
          case "category_list": return [def.id, (value as string[]).flatMap((id) => categoryById.get(id) ?? [])];
          case "product_list": return [def.id, (value as string[]).flatMap((id) => cardById.get(id) ?? [])];
          default: return [def.id, value];
        }
      })
    );

  const SOURCE_PATH = { newest: "/products?sort=newest", best_selling: "/products?sort=best-selling", on_sale: "/products?sale=1", manual: "/products" } as const;
  const resolvePlace = (place: PlaceKey): RenderedSection[] => {
    const list = placeList(document, place);
    return list.order.flatMap((id) => {
      const instance = list.sections[id];
      if (instance.disabled) return [];
      const def = manifest.sections[instance.type];
      const query: ProductQuery | null = def.products?.(instance.settings) ?? null;
      const settings = resolveSettings(def.settings, instance.settings);
      if (def.defaultCategories && (instance.settings.categories as string[]).length === 0) settings.categories = defaultCategories.map(toCategory);
      const section = {
        id,
        type: instance.type,
        settings,
        data: Object.fromEntries((def.needs ?? []).map((need) => [need, data[need]])),
        blocks: (instance.blockOrder ?? []).flatMap((blockId) => {
          const block = instance.blocks![blockId];
          if (block.disabled) return [];
          return [{ id: blockId, type: block.type, settings: resolveSettings(def.blocks.find((b: BlockDef) => b.type === block.type)!.settings, block.settings) } as ResolvedBlock];
        }),
        products:
          query?.source === "manual" ? query.productIds.flatMap((pid) => cardById.get(pid) ?? []).slice(0, query.limit) : query ? (productsByQuery.get(JSON.stringify(query)) ?? []) : [],
        sourceLink: !query ? null : query.source === "collection" ? inside(toCollection(query.collection)?.href) : inside(path(SOURCE_PATH[query.source])),
      } as ResolvedSection;
      // Real reviews instead of quotes the merchant typed; only these may be called verified.
      if (instance.type === "testimonials" && instance.settings.source === "reviews") {
        section.blocks = reviews.map((r) => ({
          id: r.id, type: "testimonial",
          settings: { quote: r.comment, name: r.authorName, location: r.authorLocation ?? "", rating: r.rating, photo: r.media[0] ? toResolvedImage(r.media[0].media, "") : null, verified: r.isVerifiedBuyer },
        }) as ResolvedBlock);
      }
      const empty = def.isEmpty?.(section) ?? false;
      return empty && !preview ? [] : [{ ...section, empty }];
    });
  };

  return {
    globals: { ...Object.fromEntries(manifest.globals.map((g) => [g.id, resolveSettings(g.settings, document.settings[g.id])])), design: manifest.key } as Record<string, StoredSettings> & { design: DesignKey },
    sections: Object.fromEntries(places.map((place) => [place, resolvePlace(place)])) as Record<P, RenderedSection[]>,
  };
}
