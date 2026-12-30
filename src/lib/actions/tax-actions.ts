"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { ForbiddenError, requireStorePermission } from "@/lib/dal";
import { readTaxChoice } from "@/lib/gst/tax-rules";
import { logActivity } from "@/lib/audit";

export type TaxFormState = { error: string | null; success: string | null };

export async function updateTaxSettingsAction(
  storeId: string,
  _prev: TaxFormState,
  formData: FormData
): Promise<TaxFormState> {
  let actorId: string;
  try {
    const ctx = await requireStorePermission(storeId, "SETTINGS_WRITE");
    actorId = ctx.user.id;
  } catch (err) {
    if (err instanceof ForbiddenError) return { error: err.message, success: null };
    throw err;
  }

  const invoicePrefix = String(formData.get("invoicePrefix") ?? "INV").trim().toUpperCase() || "INV";
  const creditNotePrefix = String(formData.get("creditNotePrefix") ?? "CN").trim().toUpperCase() || "CN";
  const isCompositionScheme = formData.get("isCompositionScheme") === "on";
  // Release 1 sells at prices that include GST (GST-10); saving moves older settings to that.
  const pricesIncludeTax = true;
  const defaultTax = readTaxChoice(String(formData.get("defaultTax") ?? ""));
  if (!defaultTax) return { error: "Choose one of the listed GST rates.", success: null };
  const defaults = { defaultTaxClassKey: defaultTax.taxClassKey, defaultGstRatePercent: defaultTax.gstRatePercent };

  await prisma.taxSettings.upsert({
    where: { storeId },
    create: {
      storeId,
      isCompositionScheme,
      pricesIncludeTax,
      invoicePrefix,
      creditNotePrefix,
      ...defaults,
    },
    update: {
      isCompositionScheme,
      pricesIncludeTax,
      invoicePrefix,
      creditNotePrefix,
      ...defaults,
    },
  });

  await logActivity({
    storeId,
    actorUserId: actorId,
    action: "TAX_SETTINGS_UPDATED",
    entityType: "TaxSettings",
    metadata: { invoicePrefix },
  });

  revalidatePath(`/dashboard/stores/${storeId}/settings`);
  return { error: null, success: "GST & tax settings saved." };
}
