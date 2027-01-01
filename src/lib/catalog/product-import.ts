import { taxChoiceValue } from "@/lib/gst/tax-rules";
import type { Prisma } from "@/generated/prisma/client";
import { logActivity } from "@/lib/audit";
import { refreshStoreCollections } from "@/lib/catalog/collections";
import { parseCsv, unescapeCsvCell } from "@/lib/catalog/csv";
import { readProductForm, type ProductInput } from "@/lib/catalog/product-input";
import { createProduct, ProductSaveError, updateProduct } from "@/lib/catalog/product-service";
import { combinationKey } from "@/lib/catalog/variant-diff";
import { parseCustomFieldValues, type CustomFieldValues } from "@/lib/custom-fields";
import { prisma } from "@/lib/db";
import { assertEntitlement, EntitlementError } from "@/lib/entitlements";
import { moveStockTx } from "@/lib/inventory";
import { importImageFromUrl, setProductPhotosTx } from "@/lib/media";
import { slugify } from "@/lib/store-resolution";

/**
 * Product spreadsheets. One row per product, or one row per variant with the same "slug".
 * The slug decides whether a row changes a product or adds one, so a file can be imported twice.
 * An empty cell or a missing column leaves the saved value as it is.
 */
export const IMPORT_COLUMNS = [
  "name", "slug", "description", "shortDescription", "status", "categorySlug", "brand", "productType", "tags",
  "option1Name", "option1Value", "option2Name", "option2Value", "option3Name", "option3Value",
  "priceRupees", "mrpRupees", "inventory", "sku", "barcode", "onSale",
  "hsnCode", "gstRatePercent", "weightGrams", "countryOfOrigin", "imageUrls",
] as const;
type Column = (typeof IMPORT_COLUMNS)[number];

export const MAX_IMPORT_ROWS = 10_000;

export type ImportIssue = { line: number; message: string };
type PlannedProduct = {
  line: number;
  slug: string;
  name: string;
  existingId: string | null;
  input: ProductInput;
  customFields: CustomFieldValues;
  /** Stock as counted by the merchant; the key is the combination of options, or "" for the product. */
  stock: Map<string, number>;
  imageUrls: string[];
};
export type ImportPlan = { products: PlannedProduct[]; issues: ImportIssue[]; totalRows: number };

const existingInclude = {
  variants: { orderBy: { sortOrder: "asc" } },
  options: { orderBy: { position: "asc" }, include: { values: { orderBy: { position: "asc" } } } },
} satisfies Prisma.ProductInclude;
type ExistingProduct = Prisma.ProductGetPayload<{ include: typeof existingInclude }>;

type Row = { line: number; get: (column: Column) => string };

function savedOptionValues(v: { optionValues: unknown; optionName: string; optionValue: string }): Record<string, string> {
  const values = v.optionValues && typeof v.optionValues === "object" && !Array.isArray(v.optionValues) ? (v.optionValues as Record<string, string>) : {};
  return Object.keys(values).length > 0 ? values : { [v.optionName]: v.optionValue };
}

/** The saved product as the product form would send it, so an import follows exactly the same rules. */
function savedFields(p: ExistingProduct): Record<string, string> {
  const rupees = (paise: number | null) => (paise === null ? "" : String(paise / 100));
  return {
    name: p.name, description: p.description, shortDescription: p.shortDescription ?? "", status: p.status, brand: p.brand ?? "",
    productType: p.productType ?? "", tags: p.tags.join(","), shippingReturnsNote: p.shippingReturnsNote ?? "", countryOfOrigin: p.countryOfOrigin ?? "",
    priceRupees: rupees(p.priceInPaise), mrpRupees: rupees(p.mrpInPaise), costRupees: rupees(p.costInPaise), sku: p.sku ?? "", barcode: p.barcode ?? "",
    hsnCode: p.hsnCode ?? "", gstRatePercent: taxChoiceValue(p), weightGrams: p.weightGrams === null ? "" : String(p.weightGrams),
    seoTitle: p.seoTitle ?? "", seoDescription: p.seoDescription ?? "", trackInventory: p.trackInventory ? "on" : "off",
    lowStockThreshold: String(p.lowStockThreshold), continueSellingOutOfStock: p.continueSellingOutOfStock ? "on" : "off",
    categoryId: p.categoryId ?? "", sizeChartId: p.sizeChartId ?? "", videoMediaId: p.videoMediaId ?? "",
  };
}

function optionsOf(row: Row): Record<string, string> {
  const values: Record<string, string> = {};
  for (const n of [1, 2, 3] as const) {
    const [name, value] = [row.get(`option${n}Name`), row.get(`option${n}Value`)];
    if (Boolean(name) !== Boolean(value)) throw new ProductSaveError(`Option ${n} needs both a name and a value.`);
    if (name) values[name] = value;
  }
  return values;
}

function numberIn(row: Row, column: Column, whole = false): number | null {
  const raw = row.get(column).replace(/[₹\s]/g, "").replace(/,/g, "");
  if (raw === "") return null;
  const value = Number(raw);
  if (!Number.isFinite(value) || value < 0 || (whole && !Number.isInteger(value))) {
    throw new ProductSaveError(`"${row.get(column)}" in the column ${column} is not a valid ${whole ? "whole " : ""}number.`);
  }
  return value;
}

function yesNo(row: Row, column: Column): boolean | null {
  const raw = row.get(column).toLowerCase();
  if (raw === "") return null;
  if (["yes", "true", "1"].includes(raw)) return true;
  if (["no", "false", "0"].includes(raw)) return false;
  throw new ProductSaveError(`Write yes or no in the column ${column}.`);
}

function planProduct(slug: string, rows: Row[], existing: ExistingProduct | null, categories: Map<string, string>, issues: ImportIssue[]): PlannedProduct | null {
  const before = issues.length;
  const fields: Record<string, string> = existing ? savedFields(existing) : { status: "ACTIVE" };
  const stock = new Map<string, number>();
  const variants: Record<string, unknown>[] = [];
  let cheapest: { price: number; mrp: number | null } | null = null;

  for (const [i, row] of rows.entries()) {
    try {
      const [price, mrp, inventory, weight] = [numberIn(row, "priceRupees"), numberIn(row, "mrpRupees"), numberIn(row, "inventory", true), numberIn(row, "weightGrams", true)];
      if (i === 0) {
        for (const column of ["name", "description", "shortDescription", "brand", "productType", "tags", "hsnCode", "gstRatePercent", "countryOfOrigin"] as const) {
          if (row.get(column)) fields[column] = row.get(column);
        }
        if (row.get("status")) fields.status = row.get("status").toUpperCase();
        if (row.get("categorySlug")) {
          const id = categories.get(row.get("categorySlug").toLowerCase());
          if (!id) throw new ProductSaveError(`There is no category with the address "${row.get("categorySlug")}".`);
          fields.categoryId = id;
        }
        fields.description ||= fields.name ?? "";
      }

      const optionValues = optionsOf(row);
      if (Object.keys(optionValues).length === 0) {
        if (rows.length > 1) throw new ProductSaveError("Several rows have the same product address. Give each row its options, or remove the extra row.");
        if (existing?.variants.some((v) => v.isActive) && (inventory !== null || price !== null)) {
          throw new ProductSaveError("This product has variants. Add the option columns to change their price or stock.");
        }
        if (price !== null) fields.priceRupees = String(price);
        if (mrp !== null) fields.mrpRupees = String(mrp);
        if (weight !== null) fields.weightGrams = String(weight);
        if (row.get("sku")) fields.sku = row.get("sku");
        if (row.get("barcode")) fields.barcode = row.get("barcode");
        if (inventory !== null) stock.set("", inventory);
        if (!existing) fields.inventory = String(inventory ?? 0);
        continue;
      }

      const key = combinationKey(optionValues);
      const saved = existing?.variants.find((v) => combinationKey(savedOptionValues(v)) === key);
      if (variants.some((v) => v.key === key)) throw new ProductSaveError("This combination of options is listed twice.");
      if (!saved && price === null) throw new ProductSaveError("A new variant needs a price.");
      const finalPrice = price ?? (saved!.priceInPaise ?? existing!.priceInPaise + saved!.priceAdjustmentInPaise) / 100;
      const finalMrp = mrp ?? (saved?.mrpInPaise ? saved.mrpInPaise / 100 : null);
      if (!cheapest || finalPrice < cheapest.price) cheapest = { price: finalPrice, mrp: finalMrp };
      if (inventory !== null) stock.set(key, inventory);
      variants.push({
        key, id: saved?.id, optionValues, priceRupees: finalPrice, mrpRupees: finalMrp, inventory: inventory ?? 0,
        sku: row.get("sku") || saved?.sku || "", barcode: row.get("barcode") || saved?.barcode || "",
        weightGrams: weight ?? saved?.weightGrams ?? null, isActive: yesNo(row, "onSale") ?? saved?.isActive ?? true,
      });
    } catch (err) {
      if (!(err instanceof ProductSaveError)) throw err;
      issues.push({ line: row.line, message: err.message });
    }
  }
  if (issues.length > before) return null;

  const form = new FormData();
  if (variants.length > 0) {
    // Variants that are not in the file stay as they are.
    const listed = new Set(variants.map((v) => v.key));
    const others = (existing?.variants ?? [])
      .filter((v) => !listed.has(combinationKey(savedOptionValues(v))))
      .map((v) => ({
        id: v.id, optionValues: savedOptionValues(v), priceRupees: (v.priceInPaise ?? existing!.priceInPaise + v.priceAdjustmentInPaise) / 100,
        mrpRupees: v.mrpInPaise ? v.mrpInPaise / 100 : null, sku: v.sku ?? "", barcode: v.barcode ?? "", weightGrams: v.weightGrams, isActive: v.isActive,
      }));
    form.set("variantsJson", JSON.stringify([...variants, ...others.filter((o) => o.isActive)]));
    form.set("optionsJson", JSON.stringify((existing?.options ?? []).map((o) => ({ name: o.name, values: o.values.map(({ value, swatchHex }) => ({ value, swatchHex })) }))));
    // Lists show one price per product: the lowest one.
    const lowest = [cheapest!, ...others.filter((o) => o.isActive).map((o) => ({ price: o.priceRupees, mrp: o.mrpRupees }))].sort((a, b) => a.price - b.price)[0];
    fields.priceRupees = String(lowest.price);
    fields.mrpRupees = lowest.mrp ? String(lowest.mrp) : "";
  }
  for (const [name, value] of Object.entries(fields)) form.set(name, value);
  form.set("slug", slug);
  const { input, error } = readProductForm(form);
  if (error !== null) {
    issues.push({ line: rows[0].line, message: error });
    return null;
  }
  const imageUrls = [...new Set(rows.flatMap((r) => r.get("imageUrls").split(/[|\n]/)).map((u) => u.trim()).filter(Boolean))].slice(0, 20);
  return {
    line: rows[0].line, slug, name: input.fields.name, existingId: existing?.id ?? null, input,
    customFields: parseCustomFieldValues(existing?.customFields), stock, imageUrls,
  };
}

/** Checks the whole file against the store without changing anything. */
export async function planProductImport(storeId: string, csv: string): Promise<ImportPlan> {
  const [header, ...lines] = parseCsv(csv);
  const issues: ImportIssue[] = [];
  const fail = (message: string): ImportPlan => ({ products: [], issues: [{ line: 1, message }], totalRows: lines.length });
  if (!header || lines.length === 0) return fail("The file needs a first row with the column names and at least one product.");
  if (lines.length > MAX_IMPORT_ROWS) return fail(`A file can have at most ${MAX_IMPORT_ROWS} rows. Split it into smaller files.`);

  const aliases: Record<string, string> = { imageurl: "imageurls", handle: "slug" };
  const position = new Map(header.cells.map((name, i) => [aliases[name.trim().toLowerCase()] ?? name.trim().toLowerCase(), i]));
  if (!position.has("name") && !position.has("slug")) return fail('The first row must contain the column "name" or "slug".');
  const unknown = [...position.keys()].filter((name) => name && !IMPORT_COLUMNS.some((c) => c.toLowerCase() === name));
  if (unknown.length > 0) return fail(`Unknown column: ${unknown.join(", ")}. Compare with the example file.`);

  const groups = new Map<string, Row[]>();
  for (const { line, cells } of lines) {
    const row: Row = { line, get: (column) => unescapeCsvCell(cells[position.get(column.toLowerCase()) ?? -1] ?? "") };
    const slug = slugify(row.get("slug") || row.get("name"));
    if (!slug) {
      issues.push({ line, message: "This row has no name, or a name without English letters. Fill in the column slug." });
      continue;
    }
    groups.set(slug, [...(groups.get(slug) ?? []), row]);
  }

  const [existing, categories] = await Promise.all([
    prisma.product.findMany({ where: { storeId, deletedAt: null, slug: { in: [...groups.keys()] } }, include: existingInclude }),
    prisma.category.findMany({ where: { storeId }, select: { id: true, slug: true } }),
  ]);
  const bySlug = new Map(existing.map((p) => [p.slug, p]));
  const categoryIds = new Map(categories.map((c) => [c.slug, c.id]));
  const products = [...groups].flatMap(([slug, rows]) => planProduct(slug, rows, bySlug.get(slug) ?? null, categoryIds, issues) ?? []);
  issues.sort((a, b) => a.line - b.line);
  return { products, issues, totalRows: lines.length };
}

async function saveProduct(storeId: string, userId: string | null, jobId: string, item: PlannedProduct): Promise<string[]> {
  const warnings: string[] = [];
  // Downloads happen before the transaction, so a slow website never holds a lock.
  const mediaIds: string[] = [];
  for (const url of item.imageUrls) {
    try {
      mediaIds.push(await importImageFromUrl(storeId, url, userId));
    } catch (err) {
      warnings.push(`The product was saved without the photo ${url}: ${err instanceof Error ? err.message : "it could not be loaded."}`);
    }
  }
  const also = async (tx: Prisma.TransactionClient, productId: string) => {
    if (item.existingId) {
      const product = await tx.product.findUniqueOrThrow({ where: { id: productId }, include: { variants: true } });
      for (const [key, counted] of item.stock) {
        const variant = key ? product.variants.find((v) => combinationKey(savedOptionValues(v)) === key) : null;
        await moveStockTx(tx, {
          storeId, productId, variantId: variant?.id, delta: counted - (variant ?? product).inventory,
          reason: "IMPORT", reference: { type: "CSV_IMPORT", id: jobId }, actorUserId: userId,
        });
      }
    }
    if (mediaIds.length > 0) {
      const current = await tx.productMedia.findMany({ where: { productId }, orderBy: { position: "asc" }, select: { mediaId: true, altOverride: true, shownFor: { select: { optionValueId: true } } } });
      // Photos that stay keep their descriptions and colours.
      if (current.map((m) => m.mediaId).join() !== mediaIds.join()) {
        await setProductPhotosTx(tx, storeId, productId, mediaIds.map((mediaId) => {
          const known = current.find((m) => m.mediaId === mediaId);
          return { mediaId, alt: known?.altOverride ?? undefined, optionValueIds: known?.shownFor.map((s) => s.optionValueId) };
        }));
      }
    }
  };
  if (item.existingId) await updateProduct(storeId, item.existingId, userId, item.input, item.customFields, true, also);
  else {
    await assertEntitlement(storeId, "create_product");
    await createProduct(storeId, userId, item.input, item.customFields, also);
  }
  return warnings;
}

/** Runs a confirmed import. Safe to repeat after a crash: rows that were saved are simply saved again. */
export async function runProductImport(jobId: string): Promise<void> {
  const job = await prisma.csvImportJob.findUnique({ where: { id: jobId } });
  if (!job || job.status !== "PROCESSING" || job.source === null) return;
  const { storeId, actorUserId } = job;
  const plan = await planProductImport(storeId, job.source);
  const issues = [...plan.issues];
  let created = 0;
  let updated = 0;
  let unsaved = 0;

  for (const [i, item] of plan.products.entries()) {
    try {
      const warnings = await saveProduct(storeId, actorUserId, jobId, item);
      issues.push(...warnings.map((message) => ({ line: item.line, message })));
      if (item.existingId) updated++;
      else created++;
    } catch (err) {
      unsaved++;
      const expected = err instanceof ProductSaveError || err instanceof EntitlementError;
      if (!expected) console.error("[import]", jobId, "line", item.line, err instanceof Error ? err.message : err);
      issues.push({ line: item.line, message: expected ? err.message : "This product could not be saved. Import the file again to retry it." });
    }
    if (i % 25 === 24) await prisma.csvImportJob.update({ where: { id: jobId }, data: { createdCount: created, updatedCount: updated } });
  }

  await refreshStoreCollections(storeId);
  await prisma.csvImportJob.update({
    where: { id: jobId },
    data: {
      status: created + updated === 0 ? "FAILED" : "COMPLETED",
      createdCount: created,
      updatedCount: updated,
      failedCount: plan.issues.length + unsaved,
      errorRows: issues.sort((a, b) => a.line - b.line),
      source: null,
      completedAt: new Date(),
    },
  });
  await logActivity({ storeId, actorUserId, action: "PRODUCTS_CSV_IMPORTED", entityType: "CsvImportJob", entityId: jobId, metadata: { created, updated, issues: issues.length } });
}
