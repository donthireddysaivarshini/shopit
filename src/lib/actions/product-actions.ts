"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { ForbiddenError, requireStorePermission } from "@/lib/dal";
import { logActivity } from "@/lib/audit";
import { assertEntitlement, EntitlementError } from "@/lib/entitlements";
import { extractAndValidateCustomFields } from "@/lib/custom-fields";
import { refreshStoreCollections } from "@/lib/catalog/collections";
import { readProductForm } from "@/lib/catalog/product-input";
import { createProduct, deleteProduct, ProductSaveError, updateProduct } from "@/lib/catalog/product-service";

export type FormState = { error: string | null };

const isExpected = (err: unknown): err is Error =>
  err instanceof ForbiddenError || err instanceof EntitlementError || err instanceof ProductSaveError;

async function readForm(storeId: string, formData: FormData) {
  const { input, error } = readProductForm(formData);
  if (error !== null) throw new ProductSaveError(error);
  const definitions = await prisma.customFieldDefinition.findMany({ where: { storeId, scope: "PRODUCT" } });
  const { values, error: fieldError } = extractAndValidateCustomFields(formData, definitions);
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
