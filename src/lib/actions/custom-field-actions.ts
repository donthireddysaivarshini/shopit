"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { ForbiddenError, requireStorePermission } from "@/lib/dal";
import { logActivity } from "@/lib/audit";
import { addSpecSetTx, SPEC_SET_KEYS } from "@/lib/catalog/spec-sets";
import { slugify } from "@/lib/store-resolution";

export type FormState = { error: string | null };

export async function createCustomFieldDefinitionAction(
  storeId: string,
  scope: "PRODUCT" | "STORE",
  _prevState: FormState,
  formData: FormData
): Promise<FormState> {
  let actorId: string;
  try {
    const ctx = await requireStorePermission(storeId, "CATALOG_WRITE");
    actorId = ctx.user.id;
  } catch (err) {
    if (err instanceof ForbiddenError) return { error: err.message };
    throw err;
  }

  const label = String(formData.get("label") ?? "").trim();
  const fieldType = z.enum(["TEXT", "TEXTAREA", "NUMBER", "BOOLEAN", "SELECT", "COLOR_SWATCH"]).safeParse(formData.get("fieldType") ?? "TEXT").data;
  if (!fieldType) return { error: "Choose the kind of field." };
  const required = formData.get("required") === "on";
  const optionsRaw = String(formData.get("options") ?? "");

  if (!label) {
    return { error: "Field label is required." };
  }

  const key = slugify(label).replace(/-/g, "_");
  if (!key) {
    return { error: "Please use a label with at least one letter or number." };
  }

  const options =
    fieldType === "SELECT" || fieldType === "COLOR_SWATCH"
      ? optionsRaw
          .split("\n")
          .map((line) => line.trim())
          .filter(Boolean)
      : [];

  if ((fieldType === "SELECT" || fieldType === "COLOR_SWATCH") && options.length === 0) {
    return { error: "Add at least one option, one per line." };
  }

  const existing = await prisma.customFieldDefinition.findUnique({
    where: { storeId_scope_key: { storeId, scope, key } },
  });
  if (existing) {
    return { error: `A ${scope.toLowerCase()} field with a similar name already exists.` };
  }

  const [groupName, unit] = [String(formData.get("groupName") ?? "").trim().slice(0, 60) || null, String(formData.get("unit") ?? "").trim().slice(0, 12) || null];
  const wanted = formData.getAll("categoryIds").map(String).filter(Boolean);
  const categoryIds = wanted.length > 0 ? (await prisma.category.findMany({ where: { storeId, id: { in: wanted } }, select: { id: true } })).map((c) => c.id) : [];
  const created = await prisma.customFieldDefinition.create({
    data: { storeId, scope, key, label, fieldType, required, options, groupName, unit, categoryIds, isHighlight: formData.get("isHighlight") === "on", sortOrder: await prisma.customFieldDefinition.count({ where: { storeId, scope } }) },
  });

  await logActivity({
    storeId,
    actorUserId: actorId,
    action: "CUSTOM_FIELD_CREATED",
    entityType: "CustomFieldDefinition",
    entityId: created.id,
    metadata: { scope, key, fieldType },
  });

  revalidatePath(`/dashboard/stores/${storeId}/custom-fields`);
  return { error: null };
}

const setSchema = z.object({ set: z.enum(SPEC_SET_KEYS), categoryId: z.string().max(40).nullable() });

/** Ready-made fields for phones, laptops and so on. Fields that exist already are only offered for one more category. */
export async function addSpecSetAction(storeId: string, input: z.input<typeof setSchema>): Promise<FormState & { added?: number }> {
  try {
    const { user } = await requireStorePermission(storeId, "CATALOG_WRITE");
    const parsed = setSchema.safeParse(input);
    if (!parsed.success) return { error: "Choose one of the listed sets." };
    const { set, categoryId } = parsed.data;
    if (categoryId && !(await prisma.category.findFirst({ where: { id: categoryId, storeId }, select: { id: true } }))) return { error: "This category no longer exists." };
    const added = await prisma.$transaction((tx) => addSpecSetTx(tx, storeId, set, categoryId));
    await logActivity({ storeId, actorUserId: user.id, action: "CUSTOM_FIELDS_ADDED", entityType: "CustomFieldDefinition", metadata: { set, added } });
    revalidatePath(`/dashboard/stores/${storeId}/custom-fields`);
    return { error: null, added };
  } catch (err) {
    if (err instanceof ForbiddenError) return { error: err.message };
    throw err;
  }
}

/** Shows or hides a field next to the price and on product cards. */
export async function toggleHighlightAction(storeId: string, definitionId: string, on: boolean): Promise<FormState> {
  try {
    await requireStorePermission(storeId, "CATALOG_WRITE");
    if (on && (await prisma.customFieldDefinition.count({ where: { storeId, scope: "PRODUCT", isHighlight: true } })) >= 20) return { error: "Mark at most 20 fields as important." };
    await prisma.customFieldDefinition.updateMany({ where: { id: String(definitionId), storeId }, data: { isHighlight: on === true } });
    revalidatePath(`/dashboard/stores/${storeId}/custom-fields`);
    return { error: null };
  } catch (err) {
    if (err instanceof ForbiddenError) return { error: err.message };
    throw err;
  }
}

export async function deleteCustomFieldDefinitionAction(storeId: string, definitionId: string): Promise<void> {
  const { user } = await requireStorePermission(storeId, "CATALOG_WRITE");
  await prisma.customFieldDefinition.delete({ where: { id: definitionId, storeId } });
  await logActivity({
    storeId,
    actorUserId: user.id,
    action: "CUSTOM_FIELD_DELETED",
    entityType: "CustomFieldDefinition",
    entityId: definitionId,
  });
  revalidatePath(`/dashboard/stores/${storeId}/custom-fields`);
}
