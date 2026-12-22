"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { ForbiddenError, requireStorePermission } from "@/lib/dal";
import { logActivity } from "@/lib/audit";
import { assertEntitlement, EntitlementError } from "@/lib/entitlements";
import { slugify } from "@/lib/store-resolution";
import { parseProductsCsv } from "@/lib/catalog";

export type CatalogActionState = { error: string | null; success: string | null };

export async function createCollectionAction(
  storeId: string,
  _prevState: CatalogActionState,
  formData: FormData
): Promise<CatalogActionState> {
  void _prevState;
  let actorId: string;
  try {
    const ctx = await requireStorePermission(storeId, "CATALOG_WRITE");
    actorId = ctx.user.id;
  } catch (err) {
    if (err instanceof ForbiddenError) return { error: err.message, success: null };
    throw err;
  }

  const name = String(formData.get("name") ?? "").trim();
  const type = String(formData.get("type") ?? "MANUAL").toUpperCase() === "SMART" ? "SMART" : "MANUAL";
  const description = String(formData.get("description") ?? "").trim() || null;
  const maxPriceRupeesRaw = String(formData.get("maxPriceRupees") ?? "").trim();
  const inStockOnly = formData.get("inStockOnly") === "on";

  if (!name) return { error: "Collection name is required.", success: null };
  const slug = slugify(name);
  if (!slug) return { error: "Collection name must contain letters or numbers.", success: null };

  const existing = await prisma.collection.findUnique({ where: { storeId_slug: { storeId, slug } } });
  if (existing) return { error: `Collection "${slug}" already exists.`, success: null };

  const rules =
    type === "SMART"
      ? {
          ...(maxPriceRupeesRaw && Number(maxPriceRupeesRaw) > 0
            ? { maxPriceInPaise: Math.round(Number(maxPriceRupeesRaw) * 100) }
            : {}),
          ...(inStockOnly ? { inStockOnly: true } : {}),
        }
      : undefined;

  const created = await prisma.collection.create({
    data: { storeId, name, slug, type, description, rules },
  });

  await logActivity({
    storeId,
    actorUserId: actorId,
    action: "COLLECTION_CREATED",
    entityType: "Collection",
    entityId: created.id,
    metadata: { name, type },
  });

  revalidatePath(`/dashboard/stores/${storeId}/collections`);
  return { error: null, success: `Created ${type.toLowerCase()} collection "${name}".` };
}

export async function deleteCollectionAction(storeId: string, collectionId: string): Promise<void> {
  const { user } = await requireStorePermission(storeId, "CATALOG_WRITE");
  await prisma.collection.deleteMany({ where: { id: collectionId, storeId } });
  await logActivity({
    storeId,
    actorUserId: user.id,
    action: "COLLECTION_DELETED",
    entityType: "Collection",
    entityId: collectionId,
  });
  revalidatePath(`/dashboard/stores/${storeId}/collections`);
}

export async function createSizeChartAction(
  storeId: string,
  _prevState: CatalogActionState,
  formData: FormData
): Promise<CatalogActionState> {
  void _prevState;
  let actorId: string;
  try {
    const ctx = await requireStorePermission(storeId, "CATALOG_WRITE");
    actorId = ctx.user.id;
  } catch (err) {
    if (err instanceof ForbiddenError) return { error: err.message, success: null };
    throw err;
  }

  const name = String(formData.get("name") ?? "").trim();
  const headersRaw = String(formData.get("headers") ?? "").trim();
  const rowsRaw = String(formData.get("rows") ?? "").trim();

  if (!name || !headersRaw || !rowsRaw) {
    return { error: "Name, column headers, and at least 1 size row are required.", success: null };
  }

  const headers = headersRaw.split(",").map((h) => h.trim()).filter(Boolean);
  const rows = rowsRaw
    .split("\n")
    .map((line) => line.split(",").map((c) => c.trim()))
    .filter((r) => r.some(Boolean));

  if (headers.length < 2 || rows.length === 0) {
    return { error: "Provide at least 2 comma-separated columns and 1 row.", success: null };
  }

  const chart = await prisma.sizeChart.create({
    data: { storeId, name, headers, rows },
  });

  await logActivity({
    storeId,
    actorUserId: actorId,
    action: "SIZE_CHART_CREATED",
    entityType: "SizeChart",
    entityId: chart.id,
    metadata: { name },
  });

  revalidatePath(`/dashboard/stores/${storeId}/collections`);
  return { error: null, success: `Saved size chart "${name}".` };
}

export async function bulkUpdateInventoryAction(
  storeId: string,
  formData: FormData
): Promise<{ error: string | null }> {
  let actorId: string;
  try {
    const ctx = await requireStorePermission(storeId, "CATALOG_WRITE");
    actorId = ctx.user.id;
  } catch (err) {
    if (err instanceof ForbiddenError) return { error: err.message };
    throw err;
  }

  const productId = String(formData.get("productId") ?? "");
  const inventory = Math.max(0, Math.floor(Number(formData.get("inventory") ?? 0)));
  const priceRupees = Number(formData.get("priceRupees") ?? 0);
  if (!productId || !Number.isFinite(priceRupees) || priceRupees <= 0) {
    return { error: "Valid productId and price are required." };
  }

  await prisma.product.updateMany({
    where: { id: productId, storeId, deletedAt: null },
    data: {
      inventory,
      priceInPaise: Math.round(priceRupees * 100),
    },
  });

  await logActivity({
    storeId,
    actorUserId: actorId,
    action: "PRODUCT_BULK_ADJUSTED",
    entityType: "Product",
    entityId: productId,
    metadata: { inventory, priceRupees },
  });

  revalidatePath(`/dashboard/stores/${storeId}/products`);
  revalidatePath(`/dashboard/stores/${storeId}/inventory`);
  return { error: null };
}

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
      await prisma.product.update({
        where: { id: existing.id },
        data: {
          name: row.name,
          description: row.description,
          priceInPaise: row.priceInPaise,
          mrpInPaise: row.mrpInPaise,
          sku: row.sku,
          hsnCode: row.hsnCode,
          gstRatePercent: row.gstRatePercent,
          inventory: row.inventory,
          images: row.images.length > 0 ? row.images : existing.images,
          categoryId,
          status: row.status,
          isActive: row.status === "ACTIVE",
          deletedAt: null,
        },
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
      await prisma.product.create({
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
          images: row.images,
          categoryId,
          status: row.status,
          isActive: row.status === "ACTIVE",
        },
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
