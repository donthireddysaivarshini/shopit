import type { Prisma } from "@/generated/prisma/client";

/** Old addresses lead straight to the newest one; an address that is in use again needs no redirect. */
export async function redirectSlugTx(
  tx: Prisma.TransactionClient,
  storeId: string,
  entityType: "PRODUCT" | "CATEGORY" | "COLLECTION" | "PAGE",
  oldSlug: string,
  newSlug: string
): Promise<void> {
  if (oldSlug === newSlug) return;
  await tx.slugRedirect.updateMany({ where: { storeId, entityType, newSlug: oldSlug }, data: { newSlug } });
  await tx.slugRedirect.deleteMany({ where: { storeId, entityType, oldSlug: newSlug } });
  await tx.slugRedirect.upsert({
    where: { storeId_entityType_oldSlug: { storeId, entityType, oldSlug } },
    create: { storeId, entityType, oldSlug, newSlug },
    update: { newSlug },
  });
}
