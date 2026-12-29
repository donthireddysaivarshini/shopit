"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { ForbiddenError, requireStorePermission } from "@/lib/dal";
import { logActivity } from "@/lib/audit";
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

  const created = await prisma.customFieldDefinition.create({
    data: { storeId, scope, key, label, fieldType, required, options },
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
