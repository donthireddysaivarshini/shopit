"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { ForbiddenError, requireStorePermission } from "@/lib/dal";
import { logActivity } from "@/lib/audit";
import { slugify } from "@/lib/store-resolution";

export type FormState = { error: string | null };

export async function createCategoryAction(storeId: string, _prevState: FormState, formData: FormData): Promise<FormState> {
  let actorId: string;
  try {
    const ctx = await requireStorePermission(storeId, "CATALOG_WRITE");
    actorId = ctx.user.id;
  } catch (err) {
    if (err instanceof ForbiddenError) return { error: err.message };
    throw err;
  }

  const name = String(formData.get("name") ?? "").trim();
  if (!name) return { error: "Category name is required." };

  const slug = slugify(name);
  const existing = await prisma.category.findUnique({ where: { storeId_slug: { storeId, slug } } });
  if (existing) return { error: "A category with a similar name already exists." };

  const created = await prisma.category.create({ data: { storeId, name, slug } });
  await logActivity({
    storeId,
    actorUserId: actorId,
    action: "CATEGORY_CREATED",
    entityType: "Category",
    entityId: created.id,
    metadata: { name },
  });

  revalidatePath(`/dashboard/stores/${storeId}/categories`);
  return { error: null };
}

export async function deleteCategoryAction(storeId: string, categoryId: string): Promise<void> {
  const { user } = await requireStorePermission(storeId, "CATALOG_WRITE");
  await prisma.category.delete({ where: { id: categoryId, storeId } });
  await logActivity({
    storeId,
    actorUserId: user.id,
    action: "CATEGORY_DELETED",
    entityType: "Category",
    entityId: categoryId,
  });
  revalidatePath(`/dashboard/stores/${storeId}/categories`);
}
