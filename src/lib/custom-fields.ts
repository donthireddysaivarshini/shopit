import { z } from "zod";
import type { CustomFieldDefinition } from "@/generated/prisma/client";

export type CustomFieldValue = string | number | boolean;
export type CustomFieldValues = Record<string, CustomFieldValue>;

export function parseCustomFieldValues(json: unknown): CustomFieldValues {
  if (json && typeof json === "object" && !Array.isArray(json)) {
    return json as CustomFieldValues;
  }
  return {};
}

export function fieldFormName(key: string): string {
  return `customField_${key}`;
}

/** Builds a zod schema for validating submitted custom-field values against their definitions. */
export function zodSchemaForDefinitions(definitions: CustomFieldDefinition[]) {
  const shape: Record<string, z.ZodTypeAny> = {};

  for (const def of definitions) {
    let schema: z.ZodTypeAny;
    switch (def.fieldType) {
      case "NUMBER":
        schema = z.string().trim().min(1).pipe(z.coerce.number());
        break;
      case "BOOLEAN":
        schema = z.union([z.literal("on"), z.literal("true"), z.literal(true)]).transform(() => true);
        break;
      case "SELECT":
      case "COLOR_SWATCH":
        schema = def.options.length > 0 ? z.enum(def.options as [string, ...string[]]) : z.string();
        break;
      default:
        schema = z.string();
    }

    if (!def.required) {
      schema =
        def.fieldType === "BOOLEAN"
          ? schema.optional().default(false)
          : // First: a number field that was left empty would otherwise become 0.
            z.literal("").transform(() => undefined).or(schema.optional());
    }

    shape[def.key] = schema;
  }

  return z.object(shape);
}

/** Extracts customField_* entries from FormData, validates against definitions, returns clean values JSON. */
export function extractAndValidateCustomFields(
  formData: FormData,
  definitions: CustomFieldDefinition[]
): { values: CustomFieldValues; error: string | null } {
  const raw: Record<string, unknown> = {};
  for (const def of definitions) {
    const formValue = formData.get(fieldFormName(def.key));
    if (def.fieldType === "BOOLEAN") {
      raw[def.key] = formValue === "on" ? "on" : false;
    } else {
      raw[def.key] = formValue ?? "";
    }
  }

  const schema = zodSchemaForDefinitions(definitions);
  const result = schema.safeParse(raw);
  if (!result.success) {
    const first = result.error.issues[0];
    const def = definitions.find((d) => d.key === first?.path[0]);
    return { values: {}, error: `${def?.label ?? "A field"} is invalid or required.` };
  }

  const values: CustomFieldValues = {};
  for (const [key, value] of Object.entries(result.data)) {
    if (value !== undefined) values[key] = value as CustomFieldValue;
  }
  return { values, error: null };
}

/** Fields that belong to a product: all of the store, or only those of its category and the one above. */
export const fieldsFor = <F extends Pick<CustomFieldDefinition, "categoryIds">>(definitions: F[], category: { id: string; parentId: string | null } | null): F[] =>
  definitions.filter((d) => d.categoryIds.length === 0 || (category !== null && (d.categoryIds.includes(category.id) || (category.parentId !== null && d.categoryIds.includes(category.parentId)))));
