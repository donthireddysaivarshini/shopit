import { cache } from "react";
import { prisma } from "@/lib/db";
import { cacheVerifiedDomainMapping, getCachedDomainSubdomain } from "@/lib/domains";

const CUSTOM_DOMAIN_PREFIX = "__customdomain__";

export function parseStoreParam(param: string): { type: "subdomain" | "customDomain"; value: string } {
  if (param.startsWith(CUSTOM_DOMAIN_PREFIX)) {
    return { type: "customDomain", value: param.slice(CUSTOM_DOMAIN_PREFIX.length).toLowerCase() };
  }
  return { type: "subdomain", value: param.toLowerCase() };
}

// Deduped per-request: layout.tsx and page.tsx both resolve the same store param.
export const getStoreByParam = cache(async (param: string) => {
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
  "admin",
  "billing",
  "cdn",
  "dashboard",
  "docs",
  "help",
  "mail",
  "shopit",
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
