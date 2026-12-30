import { prisma } from "@/lib/db";
import { DEMO_STORES, DEMO_SUBDOMAINS } from "@/lib/demo-stores";
import { getStorefrontUrl } from "@/lib/storefront-url";

/** Addresses of the demo shops that exist, are open and really use the template they stand for. */
export async function loadDemoUrls(): Promise<Record<string, string>> {
  const stores = await prisma.store.findMany({ where: { subdomain: { in: DEMO_SUBDOMAINS }, status: "ACTIVE" }, select: { subdomain: true, template: { select: { key: true } } } });
  return Object.fromEntries(stores.filter((s) => DEMO_STORES[s.template.key] === s.subdomain).map((s) => [s.template.key, getStorefrontUrl(s.subdomain)]));
}
