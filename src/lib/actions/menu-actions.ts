"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import { logActivity } from "@/lib/audit";
import { ForbiddenError, requireStorePermission } from "@/lib/dal";
import { prisma } from "@/lib/db";
import { LINK_KINDS, loadLinkTargets, REFERENCE_KINDS } from "@/lib/navigation";
import { slugify } from "@/lib/store-resolution";
import { outsideUrl } from "@/templates/core/settings";

export type MenuActionState = { error: string | null; id?: string };

class MenuError extends Error {}
const MAX_ITEMS = 100;

const itemSchema = z
  .object({
    label: z.string().trim().min(1, "Give the link a name.").max(60, "The name can have at most 60 characters."),
    linkKind: z.enum(LINK_KINDS),
    linkRefId: z.string().max(80).nullish().transform((v) => v || null),
    url: z.string().trim().nullish().transform((v) => v || null),
    openInNewTab: z.boolean().default(false),
  })
  .superRefine((item, ctx) => {
    if (item.linkKind === "URL" && !(item.url && (outsideUrl.safeParse(item.url).success || /^\/(?!\/)[^\s]*$/.test(item.url)))) {
      ctx.addIssue({ code: "custom", message: "Type a full address that starts with https://" });
    }
    if ((REFERENCE_KINDS as readonly string[]).includes(item.linkKind) && !item.linkRefId) ctx.addIssue({ code: "custom", message: "Choose what the link opens." });
  })
  .transform((item) => ({ ...item, url: item.linkKind === "URL" ? item.url : null, linkRefId: (REFERENCE_KINDS as readonly string[]).includes(item.linkKind) ? item.linkRefId : null }));

async function run(storeId: string, action: string, work: (userId: string) => Promise<string | undefined>): Promise<MenuActionState> {
  try {
    const { user } = await requireStorePermission(storeId, "THEME_WRITE");
    const id = await work(user.id);
    await logActivity({ storeId, actorUserId: user.id, action, entityType: "Menu", entityId: id });
    revalidatePath(`/dashboard/stores/${storeId}/navigation`);
    return { error: null, id };
  } catch (err) {
    if (err instanceof ForbiddenError || err instanceof MenuError) return { error: err.message };
    if (err instanceof z.ZodError) return { error: err.issues[0].message };
    throw err;
  }
}

async function ownMenu(tx: Prisma.TransactionClient, storeId: string, menuId: string) {
  // One change at a time per menu, so two at once cannot build a third level.
  await tx.$executeRaw`SELECT 1 FROM "Menu" WHERE id = ${menuId} AND "storeId" = ${storeId} FOR UPDATE`;
  const menu = await tx.menu.findFirst({ where: { id: menuId, storeId }, include: { items: true } });
  if (!menu) throw new MenuError("This menu no longer exists.");
  return menu;
}

async function checkedItem(storeId: string, input: unknown) {
  const item = itemSchema.parse(input);
  if (item.linkRefId && !(await loadLinkTargets(storeId, [item])).has(`${item.linkKind}:${item.linkRefId}`)) {
    throw new MenuError("Choose something that shoppers can see in your store.");
  }
  return item;
}

export async function createMenuAction(storeId: string, name: string): Promise<MenuActionState> {
  return run(storeId, "MENU_CREATED", async () => {
    const parsed = z.string().trim().min(1, "Give the menu a name.").max(60, "The name can have at most 60 characters.").parse(name);
    const handle = slugify(parsed) || "menu";
    if (await prisma.menu.findUnique({ where: { storeId_handle: { storeId, handle } }, select: { id: true } })) throw new MenuError("A menu with a similar name already exists.");
    return (await prisma.menu.create({ data: { storeId, name: parsed, handle } })).id;
  });
}

export async function deleteMenuAction(storeId: string, menuId: string): Promise<MenuActionState> {
  return run(storeId, "MENU_DELETED", async () => {
    const menu = await prisma.menu.findFirst({ where: { id: menuId, storeId } });
    if (menu?.isSystem) throw new MenuError("This menu belongs to every store and cannot be deleted. You can empty it.");
    await prisma.menu.deleteMany({ where: { id: menuId, storeId } });
    return menuId;
  });
}

export async function addMenuItemAction(storeId: string, menuId: string, input: z.input<typeof itemSchema>): Promise<MenuActionState> {
  return run(storeId, "MENU_ITEM_ADDED", async () => {
    const item = await checkedItem(storeId, input);
    return prisma.$transaction(async (tx) => {
      const menu = await ownMenu(tx, storeId, menuId);
      if (menu.items.length >= MAX_ITEMS) throw new MenuError(`A menu can have at most ${MAX_ITEMS} links.`);
      const last = Math.max(-1, ...menu.items.filter((i) => !i.parentId).map((i) => i.sortOrder));
      return (await tx.menuItem.create({ data: { ...item, storeId, menuId, sortOrder: last + 1 } })).id;
    });
  });
}

export async function updateMenuItemAction(storeId: string, menuItemId: string, input: z.input<typeof itemSchema>): Promise<MenuActionState> {
  return run(storeId, "MENU_ITEM_UPDATED", async () => {
    const item = await checkedItem(storeId, input);
    const { count } = await prisma.menuItem.updateMany({ where: { id: menuItemId, storeId }, data: item });
    if (count === 0) throw new MenuError("This link no longer exists.");
    return menuItemId;
  });
}

/** Links below it go with it. */
export async function deleteMenuItemAction(storeId: string, menuItemId: string): Promise<MenuActionState> {
  return run(storeId, "MENU_ITEM_DELETED", async () => {
    await prisma.menuItem.deleteMany({ where: { id: menuItemId, storeId } });
    return menuItemId;
  });
}

const treeSchema = z.array(z.object({ id: z.string(), children: z.array(z.object({ id: z.string() })) })).max(MAX_ITEMS);

/** The whole menu in its new order. It must name every link exactly once, or nothing changes. */
export async function reorderMenuItemsAction(storeId: string, menuId: string, tree: z.input<typeof treeSchema>): Promise<MenuActionState> {
  return run(storeId, "MENU_REORDERED", async () => {
    const parsed = treeSchema.parse(tree);
    const rows = parsed.flatMap((top, i) => [{ id: top.id, parentId: null as string | null, sortOrder: i }, ...top.children.map((c, n) => ({ id: c.id, parentId: top.id, sortOrder: n }))]);
    await prisma.$transaction(async (tx) => {
      const menu = await ownMenu(tx, storeId, menuId);
      const own = new Set(menu.items.map((i) => i.id));
      if (rows.length !== own.size || new Set(rows.map((r) => r.id)).size !== own.size || rows.some((r) => !own.has(r.id))) {
        throw new MenuError("The menu changed while you were moving links. Reload the page and try again.");
      }
      for (const { id, ...data } of rows) await tx.menuItem.update({ where: { id }, data });
    });
    return menuId;
  });
}
