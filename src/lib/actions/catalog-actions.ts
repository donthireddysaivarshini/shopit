"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { ForbiddenError, requireStorePermission } from "@/lib/dal";
import { logActivity } from "@/lib/audit";
import { assertEntitlement, EntitlementError } from "@/lib/entitlements";
import { slugify } from "@/lib/store-resolution";
import { refreshStoreCollections } from "@/lib/catalog/collections";
import { parseProductsCsv } from "@/lib/catalog";
import { setProductPhotosFromUrlsTx } from "@/lib/media";
import { moveStockTx, recordOpeningStockTx } from "@/lib/inventory";

export type CatalogActionState = { error: string | null; success: string | null };

export async function importProductsCsvAction(
  storeId: string,
  _prevState: CatalogActionState,
  formData: FormData
): Promise<CatalogActionState> {
  void _prevState;
  let actorId: string;
  try {
    const ctx = await requireStorePermission(storeId, "CATALOG_WRITE");
    actorId = ctx.user.id;
    await assertEntitlement(storeId, "create_product");
  } catch (err) {
    if (err instanceof ForbiddenError || err instanceof EntitlementError) {
      return { error: err.message, success: null };
    }
    throw err;
  }

  const csvText = String(formData.get("csvText") ?? "");
  const parsed = parseProductsCsv(csvText);

  const categories = await prisma.category.findMany({
    where: { storeId },
    select: { id: true, slug: true },
  });
  const catMap = new Map(categories.map((c) => [c.slug, c.id]));

  let createdCount = 0;
  let updatedCount = 0;
  const errorRows = [...parsed.errors];

  for (const row of parsed.validRows) {
    const slug = slugify(row.name);
    if (!slug) {
      errorRows.push({ line: row.lineNumber, message: "Could not derive valid URL slug from name." });
      continue;
    }

    const categoryId = row.categorySlug ? catMap.get(row.categorySlug) ?? null : null;
    const existing = await prisma.product.findUnique({ where: { storeId_slug: { storeId, slug } } });

    if (existing) {
      await prisma.$transaction(async (tx) => {
        await moveStockTx(tx, {
          storeId,
          productId: existing.id,
          delta: row.inventory - existing.inventory,
          reason: "IMPORT",
          actorUserId: actorId,
        });
        await tx.product.update({
        where: { id: existing.id },
        data: {
          name: row.name,
          description: row.description,
          priceInPaise: row.priceInPaise,
          mrpInPaise: row.mrpInPaise,
          sku: row.sku,
          hsnCode: row.hsnCode,
          gstRatePercent: row.gstRatePercent,
          categoryId,
          status: row.status,
          isActive: row.status === "ACTIVE",
          deletedAt: null,
        },
      });
      if (row.images.length > 0) await setProductPhotosFromUrlsTx(tx, storeId, existing.id, row.images);
      });
      updatedCount++;
    } else {
      try {
        await assertEntitlement(storeId, "create_product");
      } catch (err) {
        errorRows.push({
          line: row.lineNumber,
          message: err instanceof EntitlementError ? err.message : "Product limit reached.",
        });
        continue;
      }
      await prisma.$transaction(async (tx) => {
      const product = await tx.product.create({
        data: {
          storeId,
          name: row.name,
          slug,
          description: row.description,
          priceInPaise: row.priceInPaise,
          mrpInPaise: row.mrpInPaise,
          sku: row.sku,
          hsnCode: row.hsnCode,
          gstRatePercent: row.gstRatePercent,
          inventory: row.inventory,
          categoryId,
          status: row.status,
          isActive: row.status === "ACTIVE",
        },
      });
      await recordOpeningStockTx(tx, storeId, [product.id], actorId);
      await setProductPhotosFromUrlsTx(tx, storeId, product.id, row.images);
      });
      createdCount++;
    }
  }

  await prisma.csvImportJob.create({
    data: {
      storeId,
      actorUserId: actorId,
      status: errorRows.length > 0 && createdCount === 0 && updatedCount === 0 ? "FAILED" : "COMPLETED",
      totalRows: parsed.validRows.length + parsed.errors.length,
      createdCount,
      updatedCount,
      failedCount: errorRows.length,
      errorRows,
      completedAt: new Date(),
    },
  });

  await refreshStoreCollections(storeId);
  await logActivity({
    storeId,
    actorUserId: actorId,
    action: "PRODUCTS_CSV_IMPORTED",
    entityType: "CsvImportJob",
    metadata: { createdCount, updatedCount, failedCount: errorRows.length },
  });

  revalidatePath(`/dashboard/stores/${storeId}/products`);
  if (createdCount === 0 && updatedCount === 0 && errorRows.length > 0) {
    return { error: `Import failed on ${errorRows.length} row(s): ${errorRows[0].message}`, success: null };
  }

  return {
    error: errorRows.length > 0 ? `${errorRows.length} row(s) skipped: ${errorRows[0].message}` : null,
    success: `Imported ${createdCount} new and ${updatedCount} updated products.`,
  };
}
