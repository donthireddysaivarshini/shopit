import { cache } from "react";
import { prisma } from "@/lib/db";
import { cacheVerifiedDomainMapping, getCachedDomainSubdomain } from "@/lib/domains";
import { isPreviewParam, previewStoreId } from "@/lib/preview";

const CUSTOM_DOMAIN_PREFIX = "__customdomain__";

export function parseStoreParam(param: string): { type: "subdomain" | "customDomain"; value: string } {
  if (param.startsWith(CUSTOM_DOMAIN_PREFIX)) {
    return { type: "customDomain", value: param.slice(CUSTOM_DOMAIN_PREFIX.length).toLowerCase() };
  }
  return { type: "subdomain", value: param.toLowerCase() };
}

/** The store with its unpublished draft applied, for active members only. */
async function getPreviewStore(storeId: string) {
  // Loaded on demand: public store pages never need the merchant session.
  const { auth } = await import("@/lib/auth");
  const session = await auth();
  if (!session?.user?.id) return null;
  const store = await prisma.store.findFirst({
    where: { id: storeId, members: { some: { userId: session.user.id, isActive: true } } },
    include: { template: true, subscription: { include: { plan: true } } },
  });
  if (!store) return null;
  const draftTemplate =
    store.draftTemplateId && store.draftTemplateId !== store.templateId
      ? await prisma.template.findUnique({ where: { id: store.draftTemplateId } })
      : null;
  return { ...store, theme: store.draftTheme ?? store.theme, template: draftTemplate ?? store.template };
}

// Deduped per-request: layout.tsx and page.tsx both resolve the same store param.
export const getStoreByParam = cache(async (param: string) => {
  if (isPreviewParam(param)) return getPreviewStore(previewStoreId(param));

  const { type, value } = parseStoreParam(param);
  if (type === "subdomain") {
    return prisma.store.findFirst({
      where: { subdomain: value },
      include: { template: true, subscription: { include: { plan: true } } },
    });
  }

  const cachedSubdomain = await getCachedDomainSubdomain(value);
  if (cachedSubdomain) {
    const cachedStore = await prisma.store.findFirst({
      where: { subdomain: cachedSubdomain },
      include: { template: true, subscription: { include: { plan: true } } },
    });
    if (cachedStore) return cachedStore;
  }

  const domainRecord = await prisma.domain.findFirst({
    where: { hostname: value, status: "VERIFIED" },
    include: {
      store: { include: { template: true, subscription: { include: { plan: true } } } },
    },
  });
  if (domainRecord) {
    await cacheVerifiedDomainMapping(value, domainRecord.store.subdomain);
    return domainRecord.store;
  }

  // Fallback for legacy fixtures populating Store.customDomain directly
  const legacyStore = await prisma.store.findFirst({
    where: { customDomain: value, domainStatus: "VERIFIED" },
    include: { template: true, subscription: { include: { plan: true } } },
  });
  if (legacyStore) {
    await cacheVerifiedDomainMapping(value, legacyStore.subdomain);
  }
  return legacyStore;
});

export function slugify(input: string): string {
  return input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
}

const RESERVED_SUBDOMAINS = new Set([
  "www",
  "app",
  "api",
  "auth",
  "account",
  "admin",
  "billing",
  "cdn",
  "checkout",
  "dashboard",
  "docs",
  "help",
  "mail",
  "preview",
  "root",
  "shop",
  "shopit",
  "shops",
  "smtp",
  "static",
  "assets",
  "status",
  "storefront",
  "support",
  "webhook",
  "webhooks",
]);

export function isReservedSubdomain(subdomain: string): boolean {
  return RESERVED_SUBDOMAINS.has(subdomain);
}
