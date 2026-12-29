"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { ForbiddenError, requireStorePermission } from "@/lib/dal";

export type PresetResult = { ok: true; presetId: string } | { ok: false; error: string };

const presetSchema = z.object({
  name: z.string().trim().min(1, "Give the list a name.").max(40, "The name can have at most 40 characters."),
  values: z
    .array(
      z.object({
        value: z.string().trim().min(1).max(40, "A value can have at most 40 characters."),
        swatchHex: z.string().regex(/^#[0-9a-f]{6}$/i, "Choose a colour.").optional(),
      })
    )
    .min(1, "Add at least one value.")
    .max(100, "Use at most 100 values."),
});

/** Saves a reusable list such as "Size: S, M, L". Saving the same name again replaces the list; products keep theirs. */
export async function saveStoreOptionPresetAction(storeId: string, input: z.input<typeof presetSchema>): Promise<PresetResult> {
  try {
    await requireStorePermission(storeId, "CATALOG_WRITE");
  } catch (err) {
    if (err instanceof ForbiddenError) return { ok: false, error: err.message };
    throw err;
  }
  const parsed = presetSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0].message };
  const { name, values } = parsed.data;
  const preset = await prisma.storeOptionPreset.upsert({
    where: { storeId_name: { storeId, name } },
    create: { storeId, name, values },
    update: { values },
  });
  revalidatePath(`/dashboard/stores/${storeId}/collections`);
  return { ok: true, presetId: preset.id };
}

export async function deleteStoreOptionPresetAction(storeId: string, presetId: string): Promise<void> {
  await requireStorePermission(storeId, "CATALOG_WRITE");
  await prisma.storeOptionPreset.deleteMany({ where: { id: presetId, storeId } });
  revalidatePath(`/dashboard/stores/${storeId}/collections`);
}
