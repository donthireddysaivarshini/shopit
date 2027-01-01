import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/db";
import { PHOTO_OPTIONS, photoOptions } from "@/lib/catalog/photo-options";
import type { ProductInput, ProductOptionInput } from "@/lib/catalog/product-input";
import { redirectSlugTx } from "@/lib/catalog/slugs";
import { planVariantDiff } from "@/lib/catalog/variant-diff";
import type { CustomFieldValues } from "@/lib/custom-fields";
import { recordOpeningStockTx } from "@/lib/inventory";
import { setProductPhotosTx } from "@/lib/media";

type Tx = Prisma.TransactionClient;

/** A reason the merchant can act on. Thrown inside the transaction, so nothing is half saved. */
export class ProductSaveError extends Error {}

/** Every id from the browser must belong to this store. */
async function checkReferences(tx: Tx, storeId: string, input: ProductInput): Promise<void> {
  const { categoryId, sizeChartId, videoMediaId } = input.fields;
  if (videoMediaId && !(await tx.mediaAsset.findFirst({ where: { id: videoMediaId, storeId, kind: "VIDEO" }, select: { id: true } }))) {
    throw new ProductSaveError("The video no longer exists in your library. Remove it and save again.");
  }
  if (categoryId && !(await tx.category.findFirst({ where: { id: categoryId, storeId }, select: { id: true } }))) {
    throw new ProductSaveError("Selected category does not belong to this store.");
  }
  if (sizeChartId && !(await tx.sizeChart.findFirst({ where: { id: sizeChartId, storeId }, select: { id: true } }))) {
    throw new ProductSaveError("Selected size chart does not belong to this store.");
  }
  if (input.modifierGroupIds?.length && (await tx.modifierGroup.count({ where: { storeId, id: { in: input.modifierGroupIds } } })) !== input.modifierGroupIds.length) {
    throw new ProductSaveError("One of the choices no longer exists. Reload the page and choose again.");
  }
  if (input.photos) {
    const ids = [...new Set(input.photos.map((p) => p.mediaId))];
    if ((await tx.mediaAsset.count({ where: { storeId, kind: "IMAGE", id: { in: ids } } })) !== ids.length) {
      throw new ProductSaveError("One of the photos no longer exists in your library. Remove it and save again.");
    }
  }
}

/** Finds the saved row of each entry: by its id first, then by its name. Ids of other products find nothing. */
function matchSaved<S extends { id: string }, N extends { id?: string }>(saved: S[], next: N[], nameOf: (row: S | N) => string): Map<N, S> {
  const found = new Map<N, S>();
  const free = new Set(saved);
  for (const test of [(n: N, s: S) => n.id === s.id, (n: N, s: S) => nameOf(n).toLowerCase() === nameOf(s).toLowerCase()]) {
    for (const entry of next) {
      const row = found.has(entry) ? undefined : [...free].find((s) => test(entry, s));
      if (!row) continue;
      found.set(entry, row);
      free.delete(row);
    }
  }
  return found;
}

/** Keeps the ids of options and values that stay, also under another name, because photos point at them. */
async function saveOptionsTx(tx: Tx, productId: string, options: ProductOptionInput[]): Promise<void> {
  const saved = await tx.productOption.findMany({ where: { productId }, include: { values: true } });
  const savedOption = matchSaved(saved, options, (o) => o.name);
  const savedValue = new Map(options.flatMap((o) => [...matchSaved(savedOption.get(o)?.values ?? [], o.values, (v) => v.value)]));
  const staying = new Set([...savedValue.values()].map((v) => v.id));
  const gone = saved.flatMap((o) => o.values).filter((v) => !staying.has(v.id)).map((v) => v.id);
  if (gone.length > 0) {
    // "Feeding and Red" without Red must not become a photo of everything that is Feeding.
    const loose = (await tx.productMedia.findMany({ where: { productId, shownFor: { some: { optionValueId: { in: gone } } } }, select: { id: true } })).map((m) => m.id);
    await tx.productMediaOption.deleteMany({ where: { productMediaId: { in: loose } } });
    await tx.productMedia.updateMany({ where: { id: { in: loose } }, data: { optionValueId: null } });
    await tx.productOptionValue.deleteMany({ where: { id: { in: gone } } });
  }
  const kept = new Set([...savedOption.values()].map((o) => o.id));
  await tx.productOption.deleteMany({ where: { productId, id: { in: saved.filter((o) => !kept.has(o.id)).map((o) => o.id) } } });

  // Names are unique. Park those that change first, so "Red" and "Maroon" can swap.
  for (const [option, old] of savedOption) if (option.name !== old.name) await tx.productOption.update({ where: { id: old.id }, data: { name: old.id } });
  for (const [value, old] of savedValue) if (value.value !== old.value) await tx.productOptionValue.update({ where: { id: old.id }, data: { value: old.id } });

  for (const [position, option] of options.entries()) {
    const old = savedOption.get(option);
    const { id: optionId } = old
      ? await tx.productOption.update({ where: { id: old.id }, data: { name: option.name, position } })
      : await tx.productOption.create({ data: { productId, name: option.name, position } });
    for (const [i, value] of option.values.entries()) {
      const data = { value: value.value, swatchHex: value.swatchHex, position: i };
      const oldValue = savedValue.get(value);
      if (oldValue) await tx.productOptionValue.update({ where: { id: oldValue.id }, data });
      else await tx.productOptionValue.create({ data: { optionId, ...data } });
    }
  }
}

/** The value ids of a photo. When one of its choices no longer exists, it becomes a general photo. */
function valueIdsOf(shownFor: Record<string, string>, values: { id: string; value: string; option: { name: string } }[]): string[] {
  const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
  const ids = Object.entries(shownFor).map(([name, value]) => values.find((v) => same(v.option.name, name) && same(v.value, value))?.id);
  return ids.every((id) => id !== undefined) ? [...new Set(ids as string[])] : [];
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
        optionValueIds: valueIdsOf(photo.shownFor, values),
      }))
    );
  }
  if (input.faqs) {
    await tx.productFaq.deleteMany({ where: { productId } });
    await tx.productFaq.createMany({ data: input.faqs.map((faq, sortOrder) => ({ ...faq, productId, sortOrder })) });
  }
  if (input.collectionIds) await saveCollectionsTx(tx, storeId, productId, input.collectionIds);
  if (input.modifierGroupIds) {
    await tx.productModifierGroup.deleteMany({ where: { productId } });
    await tx.productModifierGroup.createMany({ data: input.modifierGroupIds.map((groupId, sortOrder) => ({ productId, groupId, sortOrder })) });
  }
}

function sellingData({ selling }: ProductInput) {
  const { launchAt, servingTimes } = selling;
  return { ...(launchAt !== undefined ? { launchAt } : {}), ...(servingTimes !== undefined ? { servingTimes: servingTimes ?? Prisma.DbNull } : {}) };
}

const TX = { timeout: 20_000 };

function uniqueSlugError(err: unknown): never {
  if (err && typeof err === "object" && "code" in err && err.code === "P2002") {
    throw new ProductSaveError("Another product was saved with the same web address at the same moment. Please try again.");
  }
  throw err;
}

/** More work that must succeed or fail together with the save. */
type AlsoTx = (tx: Tx, productId: string) => Promise<void>;

export async function createProduct(storeId: string, userId: string | null, input: ProductInput, customFields: CustomFieldValues, also?: AlsoTx) {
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
          ...sellingData(input),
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
      await also?.(tx, product.id);
      return product;
    }, TX)
    .catch(uniqueSlugError);
}

export async function updateProduct(
  storeId: string,
  productId: string,
  userId: string | null,
  input: ProductInput,
  customFields: CustomFieldValues,
  keepSlug: boolean,
  also?: AlsoTx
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
          ...sellingData(input),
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
        await redirectSlugTx(tx, storeId, "PRODUCT", existing.slug, slug);
      }

      await saveDetailsTx(tx, storeId, productId, input);
      await recordOpeningStockTx(tx, storeId, [productId], userId);
      await also?.(tx, productId);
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

async function freeSlugTx(tx: Tx, storeId: string, wanted: string): Promise<string> {
  const taken = new Set((await tx.product.findMany({ where: { storeId, slug: { startsWith: wanted } }, select: { slug: true } })).map((p) => p.slug));
  if (!taken.has(wanted)) return wanted;
  let n = 2;
  while (taken.has(`${wanted}-${n}`)) n++;
  return `${wanted}-${n}`;
}

/** A draft copy with the same details, photos and variants. Stock and codes are not copied: they belong to real pieces. */
export async function duplicateProduct(storeId: string, productId: string): Promise<{ id: string; name: string }> {
  return prisma
    .$transaction(async (tx) => {
      const source = await tx.product.findFirst({
        where: { id: productId, storeId, deletedAt: null },
        include: {
          variants: { where: { isActive: true } },
          options: { include: { values: true } },
          media: { include: { shownFor: PHOTO_OPTIONS }, orderBy: { position: "asc" } },
          faqs: true,
          modifierGroups: true,
          collections: { where: { collection: { type: "MANUAL" } } },
        },
      });
      if (!source) throw new ProductSaveError("Product not found.");
      const {
        id: _id, createdAt: _created, updatedAt: _updated, variants, options, media, faqs, modifierGroups, collections, servingTimes, imageAlts, customFields, dimensionsCm, ...details
      } = source;
      void [_id, _created, _updated];
      const copy = await tx.product.create({
        data: {
          ...details,
          imageAlts: imageAlts ?? {},
          customFields: customFields ?? {},
          dimensionsCm: dimensionsCm ?? undefined,
          name: `${source.name.slice(0, 190)} (copy)`,
          slug: await freeSlugTx(tx, storeId, `${source.slug}-copy`),
          status: "DRAFT",
          isActive: false,
          isSample: false,
          publishedAt: null,
          salesCount: 0,
          inventory: 0,
          sku: null,
          barcode: null,
          variants: {
            create: variants.map((v) => ({
              title: v.title, optionValues: v.optionValues ?? {}, optionName: v.optionName, optionValue: v.optionValue, priceInPaise: v.priceInPaise,
              mrpInPaise: v.mrpInPaise, priceAdjustmentInPaise: v.priceAdjustmentInPaise, weightGrams: v.weightGrams, sortOrder: v.sortOrder, inventory: 0,
            })),
          },
          options: {
            create: options.map((o) => ({
              name: o.name, position: o.position, values: { create: o.values.map(({ value, position, swatchHex }) => ({ value, position, swatchHex })) },
            })),
          },
          modifierGroups: { create: modifierGroups.map(({ groupId, sortOrder }) => ({ groupId, sortOrder })) },
          servingTimes: servingTimes ?? undefined,
          launchAt: null,
          soldOutUntil: null,
          faqs: { create: faqs.map(({ question, answer, sortOrder }) => ({ question, answer, sortOrder })) },
          collections: { create: collections.map(({ collectionId, position }) => ({ collectionId, position })) },
        },
        include: { options: { include: { values: true } } },
      });
      const values = copy.options.flatMap((option) => option.values.map((v) => ({ ...v, option })));
      await setProductPhotosTx(tx, storeId, copy.id, media.map((m) => ({ mediaId: m.mediaId, alt: m.altOverride ?? undefined, optionValueIds: valueIdsOf(photoOptions(m), values) })));
      return { id: copy.id, name: copy.name };
    }, TX)
    .catch(uniqueSlugError);
}

/** Brings a deleted product back as a draft, under its old address when that is still free. */
export async function restoreProduct(storeId: string, productId: string): Promise<void> {
  await prisma
    .$transaction(async (tx) => {
      const product = await tx.product.findFirst({ where: { id: productId, storeId, deletedAt: { not: null } }, select: { slug: true } });
      if (!product) throw new ProductSaveError("This product was already restored.");
      const slug = await freeSlugTx(tx, storeId, product.slug.replace(/-deleted-[a-z0-9]{8}$/, ""));
      await tx.product.update({ where: { id: productId, storeId }, data: { deletedAt: null, status: "DRAFT", isActive: false, slug } });
    }, TX)
    .catch(uniqueSlugError);
}

export type BulkChange =
  | { kind: "status"; value: "DRAFT" | "ACTIVE" | "ARCHIVED" }
  | { kind: "category"; value: string | null }
  | { kind: "collection"; value: string }
  | { kind: "tag"; value: string }
  | { kind: "returnable"; value: "yes" | "no" };

/** One change for many products, all or nothing. Returns how many were changed. */
export async function bulkChangeProducts(storeId: string, productIds: string[], change: BulkChange): Promise<number> {
  return prisma.$transaction(async (tx) => {
    const where = { storeId, deletedAt: null, id: { in: productIds } };
    switch (change.kind) {
      case "status": {
        const active = change.value === "ACTIVE";
        if (active) await tx.product.updateMany({ where: { ...where, publishedAt: null }, data: { publishedAt: new Date() } });
        return (await tx.product.updateMany({ where, data: { status: change.value, isActive: active } })).count;
      }
      case "returnable": return (await tx.product.updateMany({ where, data: { isReturnable: change.value === "yes" } })).count;
      case "category": {
        if (change.value && !(await tx.category.findFirst({ where: { id: change.value, storeId }, select: { id: true } }))) {
          throw new ProductSaveError("This category no longer exists.");
        }
        return (await tx.product.updateMany({ where, data: { categoryId: change.value } })).count;
      }
      case "collection": {
        const collection = await tx.collection.findFirst({ where: { id: change.value, storeId, type: "MANUAL" }, select: { id: true } });
        if (!collection) throw new ProductSaveError("Choose a collection whose products you pick yourself.");
        const products = await tx.product.findMany({ where, select: { id: true } });
        const last = await tx.productCollection.aggregate({ where: { collectionId: collection.id }, _max: { position: true } });
        const start = (last._max.position ?? -1) + 1;
        const { count } = await tx.productCollection.createMany({
          data: products.map((p, i) => ({ productId: p.id, collectionId: collection.id, position: start + i })),
          skipDuplicates: true,
        });
        return count;
      }
      case "tag": {
        const products = await tx.product.findMany({ where: { ...where, NOT: { tags: { has: change.value } } }, select: { id: true, tags: true, name: true } });
        const full = products.find((p) => p.tags.length >= 20);
        if (full) throw new ProductSaveError(`"${full.name}" already has 20 tags.`);
        return (await tx.product.updateMany({ where: { storeId, id: { in: products.map((p) => p.id) } }, data: { tags: { push: change.value } } })).count;
      }
    }
  }, TX);
}
