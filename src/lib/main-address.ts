import { prisma } from "@/lib/db";
import { getStorefrontUrl } from "@/lib/storefront-url";

/**
 * The one public address search engines should use (SF-SEO-02): the store's own domain once it is
 * verified and serves HTTPS, otherwise its Shopit address. Always from the database, never from
 * the Host header.
 */
export async function getCanonicalOrigin(store: { id: string; subdomain: string }): Promise<string> {
  const own = await prisma.domain.findFirst({
    where: { storeId: store.id, type: "CUSTOM", isPrimary: true, status: "VERIFIED", sslStatus: "ACTIVE" },
    select: { hostname: true },
  });
  return getStorefrontUrl(store.subdomain, own?.hostname);
}
