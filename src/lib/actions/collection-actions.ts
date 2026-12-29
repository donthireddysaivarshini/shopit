"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import { logActivity } from "@/lib/audit";
import { COLLECTION_SORT_MODES, collectionRulesSchema, type CollectionRules } from "@/lib/catalog/collection-rules";
import { refreshCollection } from "@/lib/catalog/collections";
import { redirectSlugTx } from "@/lib/catalog/slugs";
import { ForbiddenError, requireStorePermission } from "@/lib/dal";
import { prisma } from "@/lib/db";
import { slugify } from "@/lib/store-resolution";

export type CollectionFormState = { error: string | null; success?: string };

const optional = (max: number, label: string) =>
  z.string().trim().max(max, `${label} can have at most ${max} characters.`).default("").transform((v) => v || null);
const collectionSchema = z.object({
  name: z.string().trim().min(1, "Collection name is required.").max(80, "The name can have at most 80 characters."),
  slug: z.string().trim().default(""),
  type: z.enum(["MANUAL", "SMART"]).default("MANUAL"),
  rulesJson: z.string().default(""),
  sortMode: z.enum(COLLECTION_SORT_MODES).default("MANUAL"),
  description: optional(2000, "The description"),
  imageMediaId: z.string().default("").transform((v) => v || null),
  isActive: z.enum(["on", "off"]).default("on").transform((v) => v === "on"),
  seoTitle: optional(120, "The search title"),
  seoDescription: optional(320, "The search description"),
});

class CollectionError extends Error {}

function toState(err: unknown): CollectionFormState {
  if (err instanceof ForbiddenError || err instanceof CollectionError) return { error: err.message };
  throw err;
}

async function readCollection(tx: Prisma.TransactionClient, storeId: string, formData: FormData) {
  const parsed = collectionSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) throw new CollectionError(parsed.error.issues[0].message);
  const { rulesJson, slug, ...data } = parsed.data;

  let rules: CollectionRules | undefined;
  if (data.type === "SMART") {
    let raw: unknown;
    try {
      raw = JSON.parse(rulesJson);
    } catch {
      throw new CollectionError("Add at least one rule.");
    }
    const checked = collectionRulesSchema.safeParse(raw);
    if (!checked.success) {
      const issue = checked.error.issues[0];
      const row = issue.path[0] === "conditions" && typeof issue.path[1] === "number" ? `Rule ${issue.path[1] + 1} is not complete.` : issue.message;
      throw new CollectionError(row);
    }
    rules = checked.data;
    const categoryIds = [...new Set(rules.conditions.flatMap((c) => (c.field === "category" ? [c.value] : [])))];
    if ((await tx.category.count({ where: { storeId, id: { in: categoryIds } } })) !== categoryIds.length) {
      throw new CollectionError("One of the rules uses a category that no longer exists.");
    }
    // An automatic collection needs an order it can work out by itself.
    if (data.sortMode === "MANUAL") data.sortMode = "NEWEST";
  }
  if (data.imageMediaId && !(await tx.mediaAsset.findFirst({ where: { id: data.imageMediaId, storeId }, select: { id: true } }))) {
    throw new CollectionError("This photo no longer exists in your library.");
  }
  return { ...data, rules, slug: slugify(slug || data.name) };
}

async function checkSlug(tx: Prisma.TransactionClient, storeId: string, slug: string, ownId?: string) {
  if (!slug) throw new CollectionError("The web address must contain letters or numbers. Type one in English letters.");
  const same = await tx.collection.findUnique({ where: { storeId_slug: { storeId, slug } }, select: { id: true } });
  if (same && same.id !== ownId) throw new CollectionError(`Collection "${slug}" already exists.`);
}

export async function createCollectionAction(storeId: string, _prevState: CollectionFormState, formData: FormData): Promise<CollectionFormState> {
  void _prevState;
  let id: string;
  try {
    const { user } = await requireStorePermission(storeId, "CATALOG_WRITE");
    const created = await prisma.$transaction(async (tx) => {
      const data = await readCollection(tx, storeId, formData);
      await checkSlug(tx, storeId, data.slug);
      return tx.collection.create({ data: { ...data, storeId } });
    });
    await refreshCollection(created);
    await logActivity({ storeId, actorUserId: user.id, action: "COLLECTION_CREATED", entityType: "Collection", entityId: created.id, metadata: { name: created.name, type: created.type } });
    id = created.id;
  } catch (err) {
    return toState(err);
  }
  revalidatePath(`/dashboard/stores/${storeId}/collections`);
  redirect(`/dashboard/stores/${storeId}/collections/${id}`);
}

export async function updateCollectionAction(
  storeId: string,
  collectionId: string,
  _prevState: CollectionFormState,
  formData: FormData
): Promise<CollectionFormState> {
  void _prevState;
  try {
    const { user } = await requireStorePermission(storeId, "CATALOG_WRITE");
    const saved = await prisma.$transaction(async (tx) => {
      const existing = await tx.collection.findFirst({ where: { id: collectionId, storeId } });
      if (!existing) throw new CollectionError("This collection no longer exists.");
      const data = await readCollection(tx, storeId, formData);
      // Themes and menus find the system collections by their address, so it is fixed.
      const slug = existing.isSystem || !String(formData.get("slug") ?? "").trim() ? existing.slug : data.slug;
      await checkSlug(tx, storeId, slug, collectionId);
      if (existing.type === "SMART" && data.type === "MANUAL") {
        // From now on the merchant chooses; start with what is in it today.
        await tx.productCollection.updateMany({ where: { collectionId }, data: { pinned: false } });
      }
      await redirectSlugTx(tx, storeId, "COLLECTION", existing.slug, slug);
      return tx.collection.update({ where: { id: collectionId, storeId }, data: { ...data, slug } });
    });
    await refreshCollection(saved);
    await logActivity({ storeId, actorUserId: user.id, action: "COLLECTION_UPDATED", entityType: "Collection", entityId: collectionId, metadata: { name: saved.name } });
    revalidatePath(`/dashboard/stores/${storeId}/collections`, "layout");
    return { error: null, success: "Saved." };
  } catch (err) {
    return toState(err);
  }
}

/** Hand-picked: the exact products in order. Automatic: the pinned products that always come first. */
export async function setCollectionProductsAction(storeId: string, collectionId: string, productIds: string[]): Promise<CollectionFormState> {
  try {
    const { user } = await requireStorePermission(storeId, "CATALOG_WRITE");
    const parsed = z.array(z.string()).max(500, "Choose at most 500 products.").safeParse(productIds);
    if (!parsed.success) throw new CollectionError(parsed.error.issues[0].message);
    const ids = [...new Set(parsed.data)];
    const collection = await prisma.collection.findFirst({ where: { id: collectionId, storeId } });
    if (!collection) throw new CollectionError("This collection no longer exists.");
    if ((await prisma.product.count({ where: { storeId, deletedAt: null, id: { in: ids } } })) !== ids.length) {
      throw new CollectionError("One of the products no longer exists. Reload the page.");
    }
    const smart = collection.type === "SMART";
    await prisma.$transaction([
      prisma.productCollection.deleteMany({ where: { collectionId } }),
      prisma.productCollection.createMany({ data: ids.map((productId, position) => ({ collectionId, productId, position, pinned: smart })) }),
    ]);
    await refreshCollection(collection);
    await logActivity({ storeId, actorUserId: user.id, action: "COLLECTION_PRODUCTS_SET", entityType: "Collection", entityId: collectionId, metadata: { count: ids.length } });
    revalidatePath(`/dashboard/stores/${storeId}/collections`, "layout");
    return { error: null, success: "Saved." };
  } catch (err) {
    return toState(err);
  }
}

export async function deleteCollectionAction(storeId: string, collectionId: string): Promise<CollectionFormState> {
  try {
    const { user } = await requireStorePermission(storeId, "CATALOG_WRITE");
    const collection = await prisma.collection.findFirst({ where: { id: collectionId, storeId } });
    if (!collection) return { error: null };
    if (collection.isSystem) throw new CollectionError(`"${collection.name}" belongs to every store and cannot be deleted. You can hide it.`);
    await prisma.$transaction([
      prisma.collection.delete({ where: { id: collectionId, storeId } }),
      prisma.slugRedirect.deleteMany({ where: { storeId, entityType: "COLLECTION", newSlug: collection.slug } }),
    ]);
    await logActivity({ storeId, actorUserId: user.id, action: "COLLECTION_DELETED", entityType: "Collection", entityId: collectionId, metadata: { name: collection.name } });
    revalidatePath(`/dashboard/stores/${storeId}/collections`);
    return { error: null };
  } catch (err) {
    return toState(err);
  }
}
