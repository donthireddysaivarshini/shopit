import type { Metadata } from "next";
import { prisma } from "@/lib/db";
import { isPreviewParam } from "@/lib/preview";
import { getStoreByParam } from "@/lib/store-resolution";
import { getStorefrontUrl } from "@/lib/storefront-url";
import { parseStoreTheme } from "@/lib/theme";
import { isSafeMediaUrl } from "@/lib/validation";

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

/** Defaults for every page of a store; pages add their own title, text and address. */
export async function storeMetadata(param: string): Promise<Metadata> {
  const store = await getStoreByParam(param);
  if (!store) return { robots: { index: false } };
  const theme = parseStoreTheme(store.theme);
  const logo = theme.logoUrl && isSafeMediaUrl(theme.logoUrl) ? theme.logoUrl : undefined;
  return {
    metadataBase: new URL(await getCanonicalOrigin(store)),
    title: { default: store.name, template: `%s | ${store.name}` },
    description: theme.heroSubtext,
    openGraph: { siteName: store.name, type: "website", ...(logo ? { images: [logo] } : {}) },
    ...(logo ? { icons: { icon: logo } } : {}),
    ...(isPreviewParam(param) ? { robots: { index: false, follow: false } } : {}),
  };
}

/** `path` is the page's clean address without filters; it becomes the canonical link. */
export function pageMetadata(input: { title?: string; description?: string; path: string; image?: string }): Metadata {
  const { title, description, path, image } = input;
  return {
    ...(title ? { title } : {}),
    ...(description ? { description } : {}),
    alternates: { canonical: path },
    openGraph: { ...(title ? { title } : {}), ...(description ? { description } : {}), url: path, ...(image ? { images: [image] } : {}) },
  };
}

/** Bag, checkout, account, order and tracking pages never belong in search results (SF-SEO-04). */
export const PRIVATE_PAGE: Metadata = { robots: { index: false, follow: false } };

/** Plain text for a description: no Markdown marks, cut at a word. */
export function plainExcerpt(text: string, max = 155): string {
  const plain = text.replace(/[*_#>`]|\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/\s+/g, " ").trim();
  if (plain.length <= max) return plain;
  const cut = plain.slice(0, max);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(" "), max - 30)).trim()}…`;
}
