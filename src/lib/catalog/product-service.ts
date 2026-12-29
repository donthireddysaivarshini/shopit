import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/db";
import type { ProductInput, ProductOptionInput } from "@/lib/catalog/product-input";
import { planVariantDiff } from "@/lib/catalog/variant-diff";
import type { CustomFieldValues } from "@/lib/custom-fields";
import { recordOpeningStockTx } from "@/lib/inventory";
import { setProductPhotosTx } from "@/lib/media";

type Tx = Prisma.TransactionClient;

/** A reason the merchant can act on. Thrown inside the transaction, so nothing is half saved. */
export class ProductSaveError extends Error {}

/** Every id from the browser must belong to this store. */
async function checkReferences(tx: Tx, storeId: string, input: ProductInput): Promise<void> {
  const { categoryId, sizeChartId } = input.fields;
  if (categoryId && !(await tx.category.findFirst({ where: { id: categoryId, storeId }, select: { id: true } }))) {
    throw new ProductSaveError("Selected category does not belong to this store.");
  }
  if (sizeChartId && !(await tx.sizeChart.findFirst({ where: { id: sizeChartId, storeId }, select: { id: true } }))) {
    throw new ProductSaveError("Selected size chart does not belong to this store.");
  }
  if (input.photos) {
    const ids = [...new Set(input.photos.map((p) => p.mediaId))];
    if ((await tx.mediaAsset.count({ where: { storeId, id: { in: ids } } })) !== ids.length) {
      throw new ProductSaveError("One of the photos no longer exists in your library. Remove it and save again.");
    }
  }
}

/** Keeps the ids of options and values that stay, because photos point at them. */
async function saveOptionsTx(tx: Tx, productId: string, options: ProductOptionInput[]): Promise<void> {
  const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
  const saved = await tx.productOption.findMany({ where: { productId }, include: { values: true } });
  await tx.productOption.deleteMany({ where: { productId, id: { in: saved.filter((o) => !options.some((n) => same(n.name, o.name))).map((o) => o.id) } } });

  for (const [position, option] of options.entries()) {
    const old = saved.find((o) => same(o.name, option.name));
    if (!old) {
      await tx.productOption.create({
        data: { productId, name: option.name, position, values: { create: option.values.map((v, i) => ({ ...v, position: i })) } },
      });
      continue;
    }
    await tx.productOption.update({ where: { id: old.id }, data: { name: option.name, position } });
    await tx.productOptionValue.deleteMany({
      where: { optionId: old.id, id: { in: old.values.filter((v) => !option.values.some((n) => same(n.value, v.value))).map((v) => v.id) } },
    });
    for (const [i, value] of option.values.entries()) {
      const oldValue = old.values.find((v) => same(v.value, value.value));
      if (oldValue) await tx.productOptionValue.update({ where: { id: oldValue.id }, data: { ...value, position: i } });
      else await tx.productOptionValue.create({ data: { optionId: old.id, ...value, position: i } });
    }
  }
}

async function saveVariantsTx(tx: Tx, productId: string, rows: NonNullable<ProductInput["variants"]>["rows"]): Promise<void> {
  const saved = await tx.productVariant.findMany({ where: { productId } });
  const plan = planVariantDiff(
    saved.map((v) => {
      const values = v.optionValues && typeof v.optionValues === "object" && !Array.isArray(v.optionValues) ? (v.optionValues as Record<string, string>) : {};
      return { ...v, optionValues: Object.keys(values).length > 0 ? values : { [v.optionName]: v.optionValue } };
    }),
    rows
  );

  const goingOff = [...plan.toDeactivateIds, ...plan.toUpdate.filter((u) => !u.data.isActive).map((u) => u.id)];
  const held = await tx.stockReservation.findFirst({
    where: { productId, variantId: { in: goingOff }, status: "ACTIVE", expiresAt: { gt: new Date() } },
    select: { variant: { select: { title: true } } },
  });
  if (held) {
    throw new ProductSaveError(
      `A shopper is paying for "${held.variant?.title}" right now, so it cannot be removed yet. Try again in 10 minutes.`
    );
  }

  await tx.productVariant.updateMany({ where: { productId, id: { in: plan.toDeactivateIds } }, data: { isActive: false } });
  // Titles are unique in a product. Park the old ones first, so two variants can swap names.
  const newTitles = new Map(plan.toUpdate.map((u) => [u.id, u.data.title]));
  for (const row of saved) {
    const wanted = newTitles.get(row.id);
    const clash = wanted === undefined && rows.some((r) => r.title === row.title);
    if (clash || (wanted !== undefined && wanted !== row.title)) {
      await tx.productVariant.update({ where: { id: row.id }, data: { title: `${row.title} (${row.id})` } });
    }
  }
  for (const { id, data } of plan.toUpdate) {
    // Stock of a saved variant only changes on the stock page, with a reason (ADR-016).
    const { inventory: _stock, ...rest } = data;
    void _stock;
    await tx.productVariant.update({ where: { id }, data: rest });
  }
  if (plan.toCreate.length > 0) await tx.productVariant.createMany({ data: plan.toCreate.map((v) => ({ ...v, productId })) });
}

/** The form lists hand-picked collections and the two system ones; others follow their rules. */
async function saveCollectionsTx(tx: Tx, storeId: string, productId: string, collectionIds: string[]): Promise<void> {
  const onForm = await tx.collection.findMany({
    where: { storeId, OR: [{ type: "MANUAL" }, { isSystem: true }] },
    select: { id: true, type: true, products: { where: { productId }, select: { pinned: true } } },
  });
  for (const collection of onForm) {
    const chosen = collectionIds.includes(collection.id);
    const member = collection.products[0];
    const pinned = collection.type !== "MANUAL";
    const where = { productId_collectionId: { productId, collectionId: collection.id } };
    if (chosen && !member) {
      const last = await tx.productCollection.aggregate({ where: { collectionId: collection.id }, _max: { position: true } });
      await tx.productCollection.create({
        data: { productId, collectionId: collection.id, position: (last._max.position ?? -1) + 1, pinned },
      });
    } else if (chosen && pinned && !member?.pinned) {
      await tx.productCollection.update({ where, data: { pinned: true } });
    } else if (!chosen && member && (!pinned || member.pinned)) {
      await tx.productCollection.delete({ where });
    }
  }
}

async function saveDetailsTx(tx: Tx, storeId: string, productId: string, input: ProductInput): Promise<void> {
  if (input.variants) {
    await saveOptionsTx(tx, productId, input.variants.options);
    await saveVariantsTx(tx, productId, input.variants.rows);
  }
  if (input.photos) {
    const values = await tx.productOptionValue.findMany({ where: { option: { productId } }, include: { option: { select: { name: true } } } });
    await setProductPhotosTx(
      tx,
      storeId,
      productId,
      input.photos.map((photo) => ({
        mediaId: photo.mediaId,
        alt: photo.alt,
        optionValueId: values.find(
          (v) => v.option.name.toLowerCase() === photo.optionName?.toLowerCase() && v.value.toLowerCase() === photo.optionValue?.toLowerCase()
        )?.id,
      }))
    );
  }
  if (input.faqs) {
    await tx.productFaq.deleteMany({ where: { productId } });
    await tx.productFaq.createMany({ data: input.faqs.map((faq, sortOrder) => ({ ...faq, productId, sortOrder })) });
  }
  if (input.collectionIds) await saveCollectionsTx(tx, storeId, productId, input.collectionIds);
}

const TX = { timeout: 20_000 };

function uniqueSlugError(err: unknown): never {
  if (err && typeof err === "object" && "code" in err && err.code === "P2002") {
    throw new ProductSaveError("Another product was saved with the same web address at the same moment. Please try again.");
  }
  throw err;
}

export async function createProduct(storeId: string, userId: string, input: ProductInput, customFields: CustomFieldValues) {
  const status = input.status ?? "ACTIVE";
  return prisma
    .$transaction(async (tx) => {
      await checkReferences(tx, storeId, input);
      if (await tx.product.findUnique({ where: { storeId_slug: { storeId, slug: input.slug } }, select: { id: true } })) {
        throw new ProductSaveError("A product with a very similar name or slug already exists in this store.");
      }
      const product = await tx.product.create({
        data: {
          ...input.fields,
          storeId,
          slug: input.slug,
          status,
          isActive: status === "ACTIVE",
          publishedAt: status === "ACTIVE" ? new Date() : null,
          inventory: input.openingStock,
          images: [],
          customFields,
        },
      });
      await saveDetailsTx(tx, storeId, product.id, input);
      await recordOpeningStockTx(tx, storeId, [product.id], userId);
      return product;
    }, TX)
    .catch(uniqueSlugError);
}

export async function updateProduct(
  storeId: string,
  productId: string,
  userId: string,
  input: ProductInput,
  customFields: CustomFieldValues,
  keepSlug: boolean
) {
  return prisma
    .$transaction(async (tx) => {
      const existing = await tx.product.findFirst({ where: { id: productId, storeId, deletedAt: null } });
      if (!existing) throw new ProductSaveError("Product not found.");
      const status = input.status ?? existing.status;
      const slug = keepSlug ? existing.slug : input.slug;

      // First write of the transaction: it locks the product and refuses a stale form (AC-VAR-03).
      const { count } = await tx.product.updateMany({
        where: { id: productId, storeId, ...(input.expectedUpdatedAt ? { updatedAt: input.expectedUpdatedAt } : {}) },
        data: {
          ...input.fields,
          status,
          isActive: status === "ACTIVE",
          publishedAt: existing.publishedAt ?? (status === "ACTIVE" ? new Date() : null),
          customFields,
        },
      });
      if (count === 0) {
        const last = await tx.activityLog.findFirst({
          where: { storeId, entityType: "Product", entityId: productId },
          orderBy: { createdAt: "desc" },
          include: { actor: { select: { name: true } } },
        });
        const when = existing.updatedAt.toLocaleString("en-IN", { timeZone: "Asia/Kolkata", dateStyle: "medium", timeStyle: "short" });
        throw new ProductSaveError(
          `This product was changed by ${last?.actor?.name || "someone else"} on ${when}, after you opened it. Copy what you typed, reload the page and save again.`
        );
      }
      await checkReferences(tx, storeId, input);

      if (slug !== existing.slug) {
        if (await tx.product.findFirst({ where: { storeId, slug, id: { not: productId } }, select: { id: true } })) {
          throw new ProductSaveError(`Slug "${slug}" is already used by another product.`);
        }
        await tx.product.update({ where: { id: productId, storeId }, data: { slug } });
        const redirect = { storeId, entityType: "PRODUCT" };
        // Older addresses jump straight to the new one; an address in use again needs no redirect.
        await tx.slugRedirect.updateMany({ where: { ...redirect, newSlug: existing.slug }, data: { newSlug: slug } });
        await tx.slugRedirect.deleteMany({ where: { ...redirect, oldSlug: slug } });
        await tx.slugRedirect.upsert({
          where: { storeId_entityType_oldSlug: { ...redirect, oldSlug: existing.slug } },
          create: { ...redirect, oldSlug: existing.slug, newSlug: slug },
          update: { newSlug: slug },
        });
      }

      await saveDetailsTx(tx, storeId, productId, input);
      await recordOpeningStockTx(tx, storeId, [productId], userId);
      return { status, slug };
    }, TX)
    .catch(uniqueSlugError);
}

/** Hides the product for good and frees its web address. Orders keep their own copy of what was sold. */
export async function deleteProduct(storeId: string, productId: string): Promise<boolean> {
  const product = await prisma.product.findFirst({ where: { id: productId, storeId, deletedAt: null }, select: { slug: true } });
  if (!product) return false;
  await prisma.$transaction([
    prisma.product.update({
      where: { id: productId, storeId },
      data: { isActive: false, status: "ARCHIVED", deletedAt: new Date(), slug: `${product.slug}-deleted-${productId.slice(-8)}` },
    }),
    prisma.slugRedirect.deleteMany({ where: { storeId, entityType: "PRODUCT", newSlug: product.slug } }),
  ]);
  return true;
}
