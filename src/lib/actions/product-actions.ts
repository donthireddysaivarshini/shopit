"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { ForbiddenError, requireStorePermission } from "@/lib/dal";
import { logActivity } from "@/lib/audit";
import { assertEntitlement, EntitlementError } from "@/lib/entitlements";
import { extractAndValidateCustomFields, fieldsFor } from "@/lib/custom-fields";
import { refreshStoreCollections } from "@/lib/catalog/collections";
import { readProductForm } from "@/lib/catalog/product-input";
import {
  bulkChangeProducts,
  createProduct,
  deleteProduct,
  duplicateProduct,
  ProductSaveError,
  restoreProduct,
  updateProduct,
} from "@/lib/catalog/product-service";

export type FormState = { error: string | null };

const isExpected = (err: unknown): err is Error =>
  err instanceof ForbiddenError || err instanceof EntitlementError || err instanceof ProductSaveError;

async function readForm(storeId: string, formData: FormData) {
  const { input, error } = readProductForm(formData);
  if (error !== null) throw new ProductSaveError(error);
  const definitions = await prisma.customFieldDefinition.findMany({ where: { storeId, scope: "PRODUCT" } });
  // A laptop is not asked for the camera of a phone, and a required field of another category does not block it.
  const category = input.fields.categoryId ? await prisma.category.findFirst({ where: { id: input.fields.categoryId, storeId }, select: { id: true, parentId: true } }) : null;
  const { values, error: fieldError } = extractAndValidateCustomFields(formData, fieldsFor(definitions, category));
  if (fieldError) throw new ProductSaveError(fieldError);
  return { input, customFields: values };
}

export async function createProductAction(storeId: string, _prevState: FormState, formData: FormData): Promise<FormState> {
  void _prevState;
  try {
    const { user } = await requireStorePermission(storeId, "CATALOG_WRITE");
    await assertEntitlement(storeId, "create_product");
    const { input, customFields } = await readForm(storeId, formData);
    const created = await createProduct(storeId, user.id, input, customFields);
    await refreshStoreCollections(storeId);
    await logActivity({
      storeId,
      actorUserId: user.id,
      action: "PRODUCT_CREATED",
      entityType: "Product",
      entityId: created.id,
      metadata: { name: created.name, priceInPaise: created.priceInPaise },
    });
  } catch (err) {
    if (isExpected(err)) return { error: err.message };
    throw err;
  }
  revalidatePath(`/dashboard/stores/${storeId}/products`);
  redirect(`/dashboard/stores/${storeId}/products`);
}

export async function updateProductAction(
  storeId: string,
  productId: string,
  _prevState: FormState,
  formData: FormData
): Promise<FormState> {
  void _prevState;
  try {
    const { user } = await requireStorePermission(storeId, "CATALOG_WRITE");
    const { input, customFields } = await readForm(storeId, formData);
    const keepSlug = !String(formData.get("slug") ?? "").trim();
    const saved = await updateProduct(storeId, productId, user.id, input, customFields, keepSlug);
    await refreshStoreCollections(storeId);
    await logActivity({
      storeId,
      actorUserId: user.id,
      action: "PRODUCT_UPDATED",
      entityType: "Product",
      entityId: productId,
      metadata: { name: input.fields.name, status: saved.status },
    });
  } catch (err) {
    if (isExpected(err)) return { error: err.message };
    throw err;
  }
  revalidatePath(`/dashboard/stores/${storeId}/products`);
  redirect(`/dashboard/stores/${storeId}/products`);
}

export async function deleteProductAction(storeId: string, productId: string): Promise<void> {
  const { user } = await requireStorePermission(storeId, "CATALOG_WRITE");
  if (await deleteProduct(storeId, productId)) {
    await refreshStoreCollections(storeId);
    await logActivity({
      storeId,
      actorUserId: user.id,
      action: "PRODUCT_ARCHIVED",
      entityType: "Product",
      entityId: productId,
    });
  }
  revalidatePath(`/dashboard/stores/${storeId}/products`);
}

export async function duplicateProductAction(storeId: string, productId: string): Promise<FormState> {
  let copyId: string;
  try {
    const { user } = await requireStorePermission(storeId, "CATALOG_WRITE");
    await assertEntitlement(storeId, "create_product");
    const copy = await duplicateProduct(storeId, productId);
    copyId = copy.id;
    await logActivity({ storeId, actorUserId: user.id, action: "PRODUCT_DUPLICATED", entityType: "Product", entityId: copy.id, metadata: { name: copy.name, from: productId } });
  } catch (err) {
    if (isExpected(err)) return { error: err.message };
    throw err;
  }
  redirect(`/dashboard/stores/${storeId}/products/${copyId}`);
}

export async function restoreProductAction(storeId: string, productId: string): Promise<FormState> {
  try {
    const { user } = await requireStorePermission(storeId, "CATALOG_WRITE");
    await assertEntitlement(storeId, "create_product");
    await restoreProduct(storeId, productId);
    await logActivity({ storeId, actorUserId: user.id, action: "PRODUCT_RESTORED", entityType: "Product", entityId: productId });
  } catch (err) {
    if (isExpected(err)) return { error: err.message };
    throw err;
  }
  revalidatePath(`/dashboard/stores/${storeId}/products`);
  return { error: null };
}

const bulkSchema = z.object({
  productIds: z.array(z.string()).min(1, "Select at least one product.").max(100),
  change: z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("status"), value: z.enum(["DRAFT", "ACTIVE", "ARCHIVED"]) }),
    z.object({ kind: z.literal("category"), value: z.string().min(1).nullable() }),
    z.object({ kind: z.literal("returnable"), value: z.enum(["yes", "no"]) }),
    z.object({ kind: z.literal("collection"), value: z.string().min(1) }),
    z.object({
      kind: z.literal("tag"),
      value: z.string().trim().toLowerCase().min(1, "Type a tag.").max(40, "A tag can have at most 40 characters.").refine((v) => !v.includes(","), "Add one tag at a time."),
    }),
  ]),
});

export async function bulkUpdateProductsAction(storeId: string, input: z.input<typeof bulkSchema>): Promise<FormState & { changed?: number }> {
  try {
    const { user } = await requireStorePermission(storeId, "CATALOG_WRITE");
    const parsed = bulkSchema.safeParse(input);
    if (!parsed.success) return { error: parsed.error.issues[0].message };
    const { productIds, change } = parsed.data;
    const changed = await bulkChangeProducts(storeId, productIds, change);
    await refreshStoreCollections(storeId);
    await logActivity({ storeId, actorUserId: user.id, action: "PRODUCTS_BULK_UPDATED", entityType: "Product", metadata: { change: change.kind, value: change.value, changed } });
    revalidatePath(`/dashboard/stores/${storeId}/products`);
    return { error: null, changed };
  } catch (err) {
    if (isExpected(err)) return { error: err.message };
    throw err;
  }
}
