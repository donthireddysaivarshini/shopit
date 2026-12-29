import type { MenuItem, Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/db";
import { storefrontPath } from "@/lib/storefront-url";
import { buildMenuTree } from "@/templates/core/menu-tree";
import type { MenuNode } from "@/templates/core/settings";

/** Menus of a store. Items point to the thing itself, so a changed address never breaks a menu (AC-NAV-01). */
export const LINK_KINDS = ["HOME", "ALL_PRODUCTS", "COLLECTION", "CATEGORY", "PRODUCT", "PAGE", "POLICY", "SEARCH", "CONTACT", "URL"] as const;
export type LinkKind = (typeof LINK_KINDS)[number];
export const REFERENCE_KINDS = ["COLLECTION", "CATEGORY", "PRODUCT", "PAGE", "POLICY"] as const;
export type ReferenceKind = (typeof REFERENCE_KINDS)[number];

const FIXED: Partial<Record<string, string>> = { HOME: "/", ALL_PRODUCTS: "/products", SEARCH: "/search", CONTACT: "/contact" };

export const SYSTEM_MENUS = [
  { handle: "main-menu", name: "Main menu" },
  { handle: "footer-menu", name: "Footer menu" },
] as const;

export async function createSystemMenusTx(tx: Prisma.TransactionClient, storeId: string): Promise<void> {
  await tx.menu.createMany({ data: SYSTEM_MENUS.map((m) => ({ ...m, storeId, isSystem: true })), skipDuplicates: true });
}

type Target = { path: string; name: string };

/** Finds what the ids point to, inside this store and only when shoppers can see it. */
export async function loadLinkTargets(storeId: string, links: { linkKind: string; linkRefId: string | null }[]): Promise<Map<string, Target>> {
  const ids = (kind: ReferenceKind) => links.filter((l) => l.linkKind === kind && l.linkRefId).map((l) => l.linkRefId!);
  const none = Promise.resolve([] as { id: string; slug: string; name: string }[]);
  const select = { id: true, slug: true, name: true } as const;
  const titled = (rows: { id: string; slug: string; title: string }[]) => rows.map((r) => ({ id: r.id, slug: r.slug, name: r.title }));
  const [collections, categories, products, pages, policies] = await Promise.all([
    ids("COLLECTION").length ? prisma.collection.findMany({ where: { storeId, id: { in: ids("COLLECTION") }, isActive: true }, select }) : none,
    ids("CATEGORY").length ? prisma.category.findMany({ where: { storeId, id: { in: ids("CATEGORY") }, isVisible: true, OR: [{ parentId: null }, { parent: { isVisible: true } }] }, select }) : none,
    ids("PRODUCT").length ? prisma.product.findMany({ where: { storeId, id: { in: ids("PRODUCT") }, status: "ACTIVE", isActive: true, deletedAt: null }, select }) : none,
    ids("PAGE").length ? prisma.page.findMany({ where: { storeId, id: { in: ids("PAGE") }, isPublished: true }, select: { id: true, slug: true, title: true } }).then(titled) : none,
    ids("POLICY").length ? prisma.policyPage.findMany({ where: { storeId, id: { in: ids("POLICY") }, isPublished: true }, select: { id: true, slug: true, title: true } }).then(titled) : none,
  ]);
  const found = new Map<string, Target>();
  const add = (kind: ReferenceKind, base: string, rows: { id: string; slug: string; name: string }[]) => rows.forEach((r) => found.set(`${kind}:${r.id}`, { path: `${base}/${r.slug}`, name: r.name }));
  add("COLLECTION", "/collections", collections);
  add("CATEGORY", "/category", categories);
  add("PRODUCT", "/products", products);
  add("PAGE", "/pages", pages);
  add("POLICY", "/policies", policies);
  return found;
}

type LinkFields = Pick<MenuItem, "linkKind" | "linkRefId" | "url">;

/** The address inside the store or on another website; null when the target is gone or hidden. */
export function linkPath(item: LinkFields, targets: Map<string, Target>): string | null {
  if (item.linkKind === "URL") return item.url && /^(https?:\/\/|mailto:|tel:|\/(?!\/))/i.test(item.url) ? item.url : null;
  return FIXED[item.linkKind] ?? targets.get(`${item.linkKind}:${item.linkRefId}`)?.path ?? null;
}

/** Menus as shoppers see them, by handle. Items whose target is gone are left out (AC-NAV-02). */
export async function loadMenus(storeId: string, handles: string[], subdomainParam: string): Promise<Map<string, MenuNode[]>> {
  if (handles.length === 0) return new Map();
  const menus = await prisma.menu.findMany({ where: { storeId, handle: { in: handles } }, include: { items: { orderBy: { sortOrder: "asc" } } } });
  const targets = await loadLinkTargets(storeId, menus.flatMap((m) => m.items));
  return new Map(
    menus.map((menu) => {
      const live = menu.items.flatMap((item) => {
        const path = linkPath(item, targets);
        return path === null ? [] : [{ id: item.id, parentId: item.parentId, label: item.label, url: path, sortOrder: item.sortOrder }];
      });
      const newTab = new Map(menu.items.map((i) => [i.id, i.openInNewTab]));
      // A child whose parent is hidden must not jump to the first level.
      const shown = live.filter((i) => !i.parentId || live.some((p) => p.id === i.parentId));
      const toNode = (n: ReturnType<typeof buildMenuTree>[number]): MenuNode => ({
        id: n.id, label: n.label, href: n.url.startsWith("/") ? storefrontPath(subdomainParam, n.url) : n.url, newTab: newTab.get(n.id) ?? false, children: n.children.map(toNode),
      });
      return [menu.handle, buildMenuTree(shown, 2).map(toNode)];
    })
  );
}

/** Menus for the navigation screen, with items whose target is gone marked. */
export async function loadMenusForEditing(storeId: string) {
  const menus = await prisma.menu.findMany({ where: { storeId }, include: { items: { orderBy: { sortOrder: "asc" } } }, orderBy: [{ isSystem: "desc" }, { createdAt: "asc" }] });
  const targets = await loadLinkTargets(storeId, menus.flatMap((m) => m.items));
  return menus.map((menu) => ({
    id: menu.id, name: menu.name, handle: menu.handle, isSystem: menu.isSystem,
    items: menu.items.map((item) => ({
      id: item.id, parentId: item.parentId, label: item.label, linkKind: item.linkKind as LinkKind, linkRefId: item.linkRefId, url: item.url, openInNewTab: item.openInNewTab,
      target: targets.get(`${item.linkKind}:${item.linkRefId}`)?.name ?? null, broken: linkPath(item, targets) === null,
    })),
  }));
}
export type EditableMenu = Awaited<ReturnType<typeof loadMenusForEditing>>[number];
