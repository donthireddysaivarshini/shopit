"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import { logActivity } from "@/lib/audit";
import { refreshStoreCollections } from "@/lib/catalog/collections";
import { redirectSlugTx } from "@/lib/catalog/slugs";
import { ForbiddenError, requireStorePermission } from "@/lib/dal";
import { prisma } from "@/lib/db";
import { slugify } from "@/lib/store-resolution";

export type FormState = { error: string | null; success?: string };

const optional = (max: number, label: string) =>
  z.string().trim().max(max, `${label} can have at most ${max} characters.`).default("").transform((v) => v || null);
const categorySchema = z.object({
  name: z.string().trim().min(1, "Category name is required.").max(80, "The name can have at most 80 characters."),
  slug: z.string().trim().default(""),
  parentId: z.string().default("").transform((v) => v || null),
  description: optional(2000, "The description"),
  imageMediaId: z.string().default("").transform((v) => v || null),
  isVisible: z.enum(["on", "off"]).default("on").transform((v) => v === "on"),
  seoTitle: optional(120, "The search title"),
  seoDescription: optional(320, "The search description"),
});

class CategoryError extends Error {}

async function readCategory(tx: Prisma.TransactionClient, storeId: string, formData: FormData, categoryId: string | null) {
  const parsed = categorySchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) throw new CategoryError(parsed.error.issues[0].message);
  const data = { ...parsed.data, slug: slugify(parsed.data.slug || parsed.data.name) };
  if (!data.slug) throw new CategoryError("The web address must contain letters or numbers. Type one in English letters.");

  const same = await tx.category.findUnique({ where: { storeId_slug: { storeId, slug: data.slug } }, select: { id: true } });
  if (same && same.id !== categoryId) throw new CategoryError("A category with a similar name already exists.");
  if (data.parentId) {
    const parent = await tx.category.findFirst({ where: { id: data.parentId, storeId }, select: { parentId: true } });
    if (!parent) throw new CategoryError("The parent category does not exist.");
    if (parent.parentId || data.parentId === categoryId) throw new CategoryError("Categories can have two levels. Choose a top-level category as parent.");
    if (categoryId && (await tx.category.count({ where: { storeId, parentId: categoryId } })) > 0) {
      throw new CategoryError("This category has categories below it, so it must stay on the top level.");
    }
  }
  if (data.imageMediaId && !(await tx.mediaAsset.findFirst({ where: { id: data.imageMediaId, storeId }, select: { id: true } }))) {
    throw new CategoryError("This photo no longer exists in your library.");
  }
  return data;
}

/** Structure changes run one at a time per store, so two at once cannot build a third level. */
const lockStore = (tx: Prisma.TransactionClient, storeId: string) => tx.$executeRaw`SELECT 1 FROM "Store" WHERE id = ${storeId} FOR UPDATE`;

function toState(err: unknown): FormState {
  if (err instanceof ForbiddenError || err instanceof CategoryError) return { error: err.message };
  throw err;
}

export async function createCategoryAction(storeId: string, _prevState: FormState, formData: FormData): Promise<FormState> {
  void _prevState;
  try {
    const { user } = await requireStorePermission(storeId, "CATALOG_WRITE");
    const created = await prisma.$transaction(async (tx) => {
      await lockStore(tx, storeId);
      const data = await readCategory(tx, storeId, formData, null);
      const last = await tx.category.aggregate({ where: { storeId, parentId: data.parentId }, _max: { sortOrder: true } });
      return tx.category.create({ data: { ...data, storeId, sortOrder: (last._max.sortOrder ?? -1) + 1 } });
    });
    await logActivity({ storeId, actorUserId: user.id, action: "CATEGORY_CREATED", entityType: "Category", entityId: created.id, metadata: { name: created.name } });
    revalidatePath(`/dashboard/stores/${storeId}/categories`);
    return { error: null, success: `Added "${created.name}".` };
  } catch (err) {
    return toState(err);
  }
}

export async function updateCategoryAction(storeId: string, categoryId: string, _prevState: FormState, formData: FormData): Promise<FormState> {
  void _prevState;
  try {
    const { user } = await requireStorePermission(storeId, "CATALOG_WRITE");
    const name = await prisma.$transaction(async (tx) => {
      await lockStore(tx, storeId);
      const existing = await tx.category.findFirst({ where: { id: categoryId, storeId } });
      if (!existing) throw new CategoryError("This category no longer exists.");
      const data = await readCategory(tx, storeId, formData, categoryId);
      if (!String(formData.get("slug") ?? "").trim()) data.slug = existing.slug;
      await tx.category.update({ where: { id: categoryId, storeId }, data });
      await redirectSlugTx(tx, storeId, "CATEGORY", existing.slug, data.slug);
      return data.name;
    });
    await refreshStoreCollections(storeId);
    await logActivity({ storeId, actorUserId: user.id, action: "CATEGORY_UPDATED", entityType: "Category", entityId: categoryId, metadata: { name } });
    revalidatePath(`/dashboard/stores/${storeId}/categories`);
    return { error: null, success: "Saved." };
  } catch (err) {
    return toState(err);
  }
}

/** Sets the order of the categories below one parent (or of the top level). Unknown ids are ignored. */
export async function reorderCategoriesAction(storeId: string, parentId: string | null, orderedIds: string[]): Promise<void> {
  await requireStorePermission(storeId, "CATALOG_WRITE");
  const ids = z.array(z.string()).max(1000).parse(orderedIds);
  await prisma.$transaction(ids.map((id, sortOrder) => prisma.category.updateMany({ where: { id, storeId, parentId }, data: { sortOrder } })));
  revalidatePath(`/dashboard/stores/${storeId}/categories`);
}

/** `moveProductsTo`: another category, "none" to leave the products without one, or nothing when it is empty. */
export async function deleteCategoryAction(storeId: string, categoryId: string, moveProductsTo?: string): Promise<FormState> {
  try {
    const { user } = await requireStorePermission(storeId, "CATALOG_WRITE");
    await prisma.$transaction(async (tx) => {
      await lockStore(tx, storeId);
      const category = await tx.category.findFirst({
        where: { id: categoryId, storeId },
        select: { _count: { select: { children: true, products: { where: { deletedAt: null } } } } },
      });
      if (!category) throw new CategoryError("This category no longer exists.");
      if (category._count.children > 0) throw new CategoryError("This category has categories below it. Move or delete those first.");
      if (category._count.products > 0) {
        if (!moveProductsTo) throw new CategoryError(`${category._count.products} products are in this category. Choose where they go first.`);
        if (moveProductsTo !== "none") {
          const target = await tx.category.findFirst({ where: { id: moveProductsTo, storeId, NOT: { id: categoryId } }, select: { id: true } });
          if (!target) throw new CategoryError("Choose another category of this store.");
        }
        await tx.product.updateMany({ where: { storeId, categoryId }, data: { categoryId: moveProductsTo === "none" ? null : moveProductsTo } });
      }
      const { slug } = await tx.category.delete({ where: { id: categoryId, storeId } });
      await tx.slugRedirect.deleteMany({ where: { storeId, entityType: "CATEGORY", newSlug: slug } });
    });
    await refreshStoreCollections(storeId);
    await logActivity({ storeId, actorUserId: user.id, action: "CATEGORY_DELETED", entityType: "Category", entityId: categoryId });
    revalidatePath(`/dashboard/stores/${storeId}/categories`);
    return { error: null };
  } catch (err) {
    return toState(err);
  }
}
