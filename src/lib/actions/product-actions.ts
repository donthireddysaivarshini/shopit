"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { ForbiddenError, requireStorePermission } from "@/lib/dal";
import { logActivity } from "@/lib/audit";
import { assertEntitlement, EntitlementError } from "@/lib/entitlements";
import { slugify } from "@/lib/store-resolution";
import { rupeesToPaise } from "@/lib/money";
import { extractAndValidateCustomFields } from "@/lib/custom-fields";
import { isSafeMediaUrl } from "@/lib/validation";
import { planVariantDiff } from "@/lib/catalog/variant-diff";
import { recordOpeningStockTx } from "@/lib/inventory";

export type FormState = { error: string | null };

function parseImages(raw: string): { images: string[]; error: string | null } {
  const lines = raw
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(0, 10);

  for (const url of lines) {
    if (!isSafeMediaUrl(url)) {
      return { images: [], error: "All image URLs must start with http://, https://, or /uploads/." };
    }
  }
  return { images: lines, error: null };
}

const variantRowSchema = z.object({
  title: z.string().optional(),
  optionValues: z.record(z.string(), z.string()).optional(),
  optionName: z.string().optional(),
  optionValue: z.string().optional(),
  priceRupees: z.number().optional(),
  mrpRupees: z.number().nullable().optional(),
  priceAdjustmentRupees: z.number().optional(),
  inventory: z.number().min(0),
  sku: z.string().optional(),
});

function parseVariants(raw: string, basePriceInPaise: number) {
  if (!raw) return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];

  const rows: {
    title: string;
    optionValues: Record<string, string>;
    optionName: string;
    optionValue: string;
    priceInPaise: number;
    mrpInPaise: number | null;
    priceAdjustmentInPaise: number;
    inventory: number;
    sku: string | null;
    sortOrder: number;
  }[] = [];

  const seenTitles = new Set<string>();

  for (let idx = 0; idx < parsed.length; idx++) {
    const result = variantRowSchema.safeParse(parsed[idx]);
    if (!result.success) continue;
    const data = result.data;

    const optionValues: Record<string, string> =
      data.optionValues && Object.keys(data.optionValues).length > 0
        ? data.optionValues
        : data.optionName && data.optionValue
          ? { [data.optionName.trim()]: data.optionValue.trim() }
          : {};

    const keys = Object.keys(optionValues);
    if (keys.length === 0) continue;

    const computedTitle =
      data.title?.trim() ||
      (keys.length === 1
        ? `${keys[0]}: ${optionValues[keys[0]]}`
        : keys.map((k) => optionValues[k]).join(" / "));

    if (!computedTitle || seenTitles.has(computedTitle)) continue;
    seenTitles.add(computedTitle);

    const primaryOptionName = data.optionName?.trim() || (keys.length === 1 ? keys[0] : "Variant");
    const primaryOptionValue =
      data.optionValue?.trim() || (keys.length === 1 ? optionValues[keys[0]] : computedTitle);

    const priceInPaise =
      data.priceRupees !== undefined && Number.isFinite(data.priceRupees) && data.priceRupees > 0
        ? rupeesToPaise(data.priceRupees)
        : basePriceInPaise + rupeesToPaise(data.priceAdjustmentRupees ?? 0);

    const priceAdjustmentInPaise = priceInPaise - basePriceInPaise;
    const mrpInPaise =
      data.mrpRupees !== null && data.mrpRupees !== undefined && data.mrpRupees > 0
        ? rupeesToPaise(data.mrpRupees)
        : null;

    rows.push({
      title: computedTitle,
      optionValues,
      optionName: primaryOptionName,
      optionValue: primaryOptionValue,
      priceInPaise,
      mrpInPaise,
      priceAdjustmentInPaise,
      inventory: Math.max(0, Math.floor(data.inventory)),
      sku: data.sku?.trim() || null,
      sortOrder: idx,
    });
  }

  return rows;
}

const optionDefSchema = z.array(
  z.object({
    name: z.string().trim().min(1),
    values: z.array(z.string().trim().min(1)).min(1),
  })
);

function parseOptionsJson(raw: string) {
  if (!raw) return [];
  try {
    const parsed = optionDefSchema.safeParse(JSON.parse(raw));
    if (!parsed.success) return [];
    return parsed.data.slice(0, 3);
  } catch {
    return [];
  }
}

const faqSchema = z.array(
  z.object({
    question: z.string().trim().min(1),
    answer: z.string().trim().min(1),
  })
);

function parseFaqsJson(raw: string) {
  if (!raw) return [];
  try {
    const parsed = faqSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data.slice(0, 15) : [];
  } catch {
    return [];
  }
}

function parseCollectionIdsJson(raw: string): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

function parseImageAltsJson(raw: string): Record<string, string> {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, string>) : {};
  } catch {
    return {};
  }
}

async function getProductFieldDefinitions(storeId: string) {
  return prisma.customFieldDefinition.findMany({ where: { storeId, scope: "PRODUCT" } });
}

export async function createProductAction(storeId: string, _prevState: FormState, formData: FormData): Promise<FormState> {
  void _prevState;
  let actorId: string;
  try {
    const ctx = await requireStorePermission(storeId, "CATALOG_WRITE");
    actorId = ctx.user.id;
    await assertEntitlement(storeId, "create_product");
  } catch (err) {
    if (err instanceof ForbiddenError || err instanceof EntitlementError) {
      return { error: err.message };
    }
    throw err;
  }

  const name = String(formData.get("name") ?? "").trim();
  const description = String(formData.get("description") ?? "").trim();
  const priceRupees = Number(formData.get("priceRupees") ?? 0);
  const mrpRaw = String(formData.get("mrpRupees") ?? "").trim();
  const mrpRupees = mrpRaw ? Number(mrpRaw) : null;
  const costRaw = String(formData.get("costRupees") ?? "").trim();
  const costRupees = costRaw ? Number(costRaw) : null;
  const inventory = Number(formData.get("inventory") ?? 0);
  const { images, error: imagesError } = parseImages(String(formData.get("images") ?? ""));
  if (imagesError) return { error: imagesError };

  if (!name || !description || priceRupees <= 0) {
    return { error: "Name, description, and a price greater than ₹0 are required." };
  }
  if (mrpRupees !== null && (!Number.isFinite(mrpRupees) || mrpRupees < priceRupees)) {
    return { error: "MRP / compare-at price must be greater than or equal to selling price." };
  }

  const basePriceInPaise = rupeesToPaise(priceRupees);
  const variants = parseVariants(String(formData.get("variantsJson") ?? ""), basePriceInPaise);
  const options = parseOptionsJson(String(formData.get("optionsJson") ?? ""));
  const faqs = parseFaqsJson(String(formData.get("faqsJson") ?? ""));
  const collectionIds = parseCollectionIdsJson(String(formData.get("collectionIdsJson") ?? ""));
  const imageAlts = parseImageAltsJson(String(formData.get("imageAltsJson") ?? ""));

  const categoryId = String(formData.get("categoryId") ?? "") || null;
  const sizeChartId = String(formData.get("sizeChartId") ?? "") || null;

  if (categoryId) {
    const ownedCategory = await prisma.category.findFirst({ where: { id: categoryId, storeId }, select: { id: true } });
    if (!ownedCategory) return { error: "Selected category does not belong to this store." };
  }

  if (sizeChartId) {
    const ownedChart = await prisma.sizeChart.findFirst({ where: { id: sizeChartId, storeId }, select: { id: true } });
    if (!ownedChart) return { error: "Selected size chart does not belong to this store." };
  }

  const slug = slugify(String(formData.get("slug") ?? name));
  const existing = await prisma.product.findUnique({ where: { storeId_slug: { storeId, slug } } });
  if (existing) {
    return { error: "A product with a very similar name or slug already exists in this store." };
  }

  const definitions = await getProductFieldDefinitions(storeId);
  const { values: customFields, error: customFieldsError } = extractAndValidateCustomFields(formData, definitions);
  if (customFieldsError) return { error: customFieldsError };

  const gstRateRaw = Number(formData.get("gstRatePercent") ?? 18);
  const gstRatePercent = [0, 5, 12, 18, 28].includes(gstRateRaw) ? gstRateRaw : 18;
  const lowStockRaw = Number(formData.get("lowStockThreshold") ?? 5);
  const trackInventory = formData.has("trackInventory") ? formData.get("trackInventory") === "on" : true;
  const continueSellingOutOfStock = formData.get("continueSellingOutOfStock") === "on";
  const weightRaw = String(formData.get("weightGrams") ?? "").trim();

  const created = await prisma.$transaction(async (tx) => {
    const prod = await tx.product.create({
      data: {
        storeId,
        name,
        slug,
        description,
        priceInPaise: basePriceInPaise,
        mrpInPaise: mrpRupees !== null ? rupeesToPaise(mrpRupees) : null,
        costInPaise: costRupees !== null && costRupees > 0 ? rupeesToPaise(costRupees) : null,
        sku: String(formData.get("sku") ?? "").trim() || null,
        barcode: String(formData.get("barcode") ?? "").trim() || null,
        hsnCode: String(formData.get("hsnCode") ?? "").trim() || null,
        gstRatePercent,
        weightGrams: weightRaw ? Math.max(0, Math.round(Number(weightRaw))) : null,
        seoTitle: String(formData.get("seoTitle") ?? "").trim() || null,
        seoDescription: String(formData.get("seoDescription") ?? "").trim() || null,
        inventory: Math.max(0, Math.floor(inventory)),
        trackInventory,
        lowStockThreshold: Number.isFinite(lowStockRaw) && lowStockRaw >= 0 ? Math.floor(lowStockRaw) : 5,
        continueSellingOutOfStock,
        images,
        imageAlts,
        customFields,
        categoryId,
        sizeChartId,
        variants: variants.length > 0 ? { create: variants } : undefined,
        faqs:
          faqs.length > 0
            ? { create: faqs.map((f, idx) => ({ question: f.question, answer: f.answer, sortOrder: idx })) }
            : undefined,
      },
    });

    for (let i = 0; i < options.length; i++) {
      await tx.productOption.create({
        data: {
          productId: prod.id,
          name: options[i].name,
          position: i,
          values: {
            create: options[i].values.map((val, vIdx) => ({ value: val, position: vIdx })),
          },
        },
      });
    }

    if (collectionIds.length > 0) {
      const validCols = await tx.collection.findMany({
        where: { storeId, id: { in: collectionIds } },
        select: { id: true },
      });
      if (validCols.length > 0) {
        await tx.productCollection.createMany({
          data: validCols.map((c, idx) => ({ productId: prod.id, collectionId: c.id, position: idx })),
        });
      }
    }

    await recordOpeningStockTx(tx, storeId, [prod.id], actorId);
    return prod;
  });

  await logActivity({
    storeId,
    actorUserId: actorId,
    action: "PRODUCT_CREATED",
    entityType: "Product",
    entityId: created.id,
    metadata: { name, priceInPaise: created.priceInPaise },
  });

  revalidatePath(`/dashboard/stores/${storeId}/products`);
  redirect(`/dashboard/stores/${storeId}/products`);
}

/** Saving a product never changes the stock of what already exists; that is done on the stock page. */
function withoutStock<T extends { inventory: number }>(data: T): Omit<T, "inventory"> {
  const { inventory, ...rest } = data;
  void inventory;
  return rest;
}

export async function updateProductAction(
  storeId: string,
  productId: string,
  _prevState: FormState,
  formData: FormData
): Promise<FormState> {
  void _prevState;
  let actorId: string;
  try {
    const ctx = await requireStorePermission(storeId, "CATALOG_WRITE");
    actorId = ctx.user.id;
  } catch (err) {
    if (err instanceof ForbiddenError) return { error: err.message };
    throw err;
  }

  const existing = await prisma.product.findUnique({ where: { id: productId, storeId } });
  if (!existing) return { error: "Product not found." };

  const name = String(formData.get("name") ?? "").trim();
  const description = String(formData.get("description") ?? "").trim();
  const priceRupees = Number(formData.get("priceRupees") ?? 0);
  const mrpRaw = String(formData.get("mrpRupees") ?? "").trim();
  const mrpRupees = mrpRaw ? Number(mrpRaw) : null;
  const costRaw = String(formData.get("costRupees") ?? "").trim();
  const costRupees = costRaw ? Number(costRaw) : null;
  const { images, error: imagesError } = parseImages(String(formData.get("images") ?? ""));
  if (imagesError) return { error: imagesError };

  if (!name || !description || priceRupees <= 0) {
    return { error: "Name, description, and a price greater than ₹0 are required." };
  }
  if (mrpRupees !== null && (!Number.isFinite(mrpRupees) || mrpRupees < priceRupees)) {
    return { error: "MRP / compare-at price must be greater than or equal to selling price." };
  }

  const requestedSlugRaw = String(formData.get("slug") ?? "").trim();
  const nextSlug = requestedSlugRaw ? slugify(requestedSlugRaw) : existing.slug;
  if (nextSlug !== existing.slug) {
    const conflict = await prisma.product.findUnique({ where: { storeId_slug: { storeId, slug: nextSlug } } });
    if (conflict && conflict.id !== productId) {
      return { error: `Slug "${nextSlug}" is already used by another product.` };
    }
  }

  const isActive = formData.get("isActive") === "on";
  const basePriceInPaise = rupeesToPaise(priceRupees);
  const variants = parseVariants(String(formData.get("variantsJson") ?? ""), basePriceInPaise);
  const options = parseOptionsJson(String(formData.get("optionsJson") ?? ""));
  const faqs = parseFaqsJson(String(formData.get("faqsJson") ?? ""));
  const collectionIds = parseCollectionIdsJson(String(formData.get("collectionIdsJson") ?? ""));
  const imageAlts = parseImageAltsJson(String(formData.get("imageAltsJson") ?? ""));
  const categoryId = String(formData.get("categoryId") ?? "") || null;
  const sizeChartId = String(formData.get("sizeChartId") ?? "") || null;

  if (categoryId) {
    const ownedCategory = await prisma.category.findFirst({ where: { id: categoryId, storeId }, select: { id: true } });
    if (!ownedCategory) return { error: "Selected category does not belong to this store." };
  }

  if (sizeChartId) {
    const ownedChart = await prisma.sizeChart.findFirst({ where: { id: sizeChartId, storeId }, select: { id: true } });
    if (!ownedChart) return { error: "Selected size chart does not belong to this store." };
  }

  const definitions = await getProductFieldDefinitions(storeId);
  const { values: customFields, error: customFieldsError } = extractAndValidateCustomFields(formData, definitions);
  if (customFieldsError) return { error: customFieldsError };

  const gstRateRaw = Number(formData.get("gstRatePercent") ?? existing.gstRatePercent);
  const gstRatePercent = [0, 5, 12, 18, 28].includes(gstRateRaw) ? gstRateRaw : existing.gstRatePercent;
  const lowStockRaw = Number(formData.get("lowStockThreshold") ?? existing.lowStockThreshold);
  const trackInventory = formData.has("trackInventory") ? formData.get("trackInventory") === "on" : existing.trackInventory;
  const continueSellingOutOfStock = formData.get("continueSellingOutOfStock") === "on";
  const weightRaw = String(formData.get("weightGrams") ?? "").trim();

  await prisma.$transaction(async (tx) => {
    if (nextSlug !== existing.slug) {
      await tx.slugRedirect.upsert({
        where: {
          storeId_entityType_oldSlug: { storeId, entityType: "PRODUCT", oldSlug: existing.slug },
        },
        create: { storeId, entityType: "PRODUCT", oldSlug: existing.slug, newSlug: nextSlug },
        update: { newSlug: nextSlug },
      });
    }

    await tx.product.update({
      where: { id: productId, storeId },
      data: {
        name,
        slug: nextSlug,
        description,
        priceInPaise: basePriceInPaise,
        mrpInPaise: mrpRupees !== null ? rupeesToPaise(mrpRupees) : null,
        costInPaise: costRupees !== null && costRupees > 0 ? rupeesToPaise(costRupees) : null,
        sku: String(formData.get("sku") ?? "").trim() || null,
        barcode: String(formData.get("barcode") ?? "").trim() || null,
        hsnCode: String(formData.get("hsnCode") ?? "").trim() || null,
        gstRatePercent,
        weightGrams: weightRaw ? Math.max(0, Math.round(Number(weightRaw))) : null,
        seoTitle: String(formData.get("seoTitle") ?? "").trim() || null,
        seoDescription: String(formData.get("seoDescription") ?? "").trim() || null,
        trackInventory,
        lowStockThreshold: Number.isFinite(lowStockRaw) && lowStockRaw >= 0 ? Math.floor(lowStockRaw) : 5,
        continueSellingOutOfStock,
        images,
        imageAlts,
        isActive,
        status: isActive ? "ACTIVE" : "DRAFT",
        customFields,
        categoryId,
        sizeChartId,
        faqs: {
          deleteMany: {},
          create: faqs.map((f, idx) => ({ question: f.question, answer: f.answer, sortOrder: idx })),
        },
      },
    });

    // Preserve variant IDs in place across edits (Phase 3 ADR-014..017).
    const existingVariants = await tx.productVariant.findMany({
      where: { productId },
      select: { id: true, title: true, sku: true, isActive: true },
    });
    const variantPlan = planVariantDiff(existingVariants, variants);

    for (const upd of variantPlan.toUpdate) {
      await tx.productVariant.update({
        where: { id: upd.id, productId },
        data: withoutStock(upd.data),
      });
    }
    if (variantPlan.toDeactivateIds.length > 0) {
      await tx.productVariant.updateMany({
        where: { id: { in: variantPlan.toDeactivateIds }, productId },
        data: { isActive: false },
      });
    }
    if (variantPlan.toCreate.length > 0) {
      await tx.productVariant.createMany({
        data: variantPlan.toCreate.map((v) => ({ ...v, productId })),
      });
      await recordOpeningStockTx(tx, storeId, [productId], actorId);
    }

    await tx.productOption.deleteMany({ where: { productId } });
    for (let i = 0; i < options.length; i++) {
      await tx.productOption.create({
        data: {
          productId,
          name: options[i].name,
          position: i,
          values: {
            create: options[i].values.map((val, vIdx) => ({ value: val, position: vIdx })),
          },
        },
      });
    }

    await tx.productCollection.deleteMany({ where: { productId } });
    if (collectionIds.length > 0) {
      const validCols = await tx.collection.findMany({
        where: { storeId, id: { in: collectionIds } },
        select: { id: true },
      });
      if (validCols.length > 0) {
        await tx.productCollection.createMany({
          data: validCols.map((c, idx) => ({ productId, collectionId: c.id, position: idx })),
        });
      }
    }
  });

  await logActivity({
    storeId,
    actorUserId: actorId,
    action: "PRODUCT_UPDATED",
    entityType: "Product",
    entityId: productId,
    metadata: { name, isActive },
  });

  revalidatePath(`/dashboard/stores/${storeId}/products`);
  redirect(`/dashboard/stores/${storeId}/products`);
}

export async function deleteProductAction(storeId: string, productId: string): Promise<void> {
  const { user } = await requireStorePermission(storeId, "CATALOG_WRITE");
  await prisma.product.updateMany({
    where: { id: productId, storeId, deletedAt: null },
    data: { isActive: false, status: "ARCHIVED", deletedAt: new Date() },
  });
  await logActivity({
    storeId,
    actorUserId: user.id,
    action: "PRODUCT_ARCHIVED",
    entityType: "Product",
    entityId: productId,
  });
  revalidatePath(`/dashboard/stores/${storeId}/products`);
}
