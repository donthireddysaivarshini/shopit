import type { Metadata } from "next";
import { prisma } from "@/lib/db";
import { thumbnailUrl } from "@/lib/image-sizes";
import { isPreviewParam } from "@/lib/preview";
import { getStoreByParam } from "@/lib/store-resolution";
import { getStorefrontUrl } from "@/lib/storefront-url";
import { parseStoreTheme } from "@/lib/theme";
import { isSectioned, loadThemePage } from "@/lib/themes/page";
import { loadTrackers } from "@/lib/tracking/load";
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

type Brand = { description?: string; share?: string; icon?: string };

function legacyBrand(raw: unknown): Brand {
  const theme = parseStoreTheme(raw);
  const logo = theme.logoUrl && isSafeMediaUrl(theme.logoUrl) ? theme.logoUrl : undefined;
  return { description: theme.heroSubtext, share: logo, icon: logo };
}

/** The words of the first slide, and the pictures the merchant chose for the browser tab and shared links. */
async function sectionedBrand(store: Parameters<typeof loadThemePage>[0], param: string): Promise<Brand> {
  const { globals, sections } = await loadThemePage(store, param, "home");
  const slide = sections.find((s) => s.type === "hero_slider")?.blocks[0]?.settings as { heading?: string; subheading?: string; desktopImage?: { url: string } | null } | undefined;
  const { favicon, logo, socialImage } = globals.brand;
  const icon = favicon ?? logo;
  return {
    description: [slide?.heading, slide?.subheading].filter(Boolean).join(". ") || undefined,
    share: (socialImage ?? slide?.desktopImage ?? logo)?.url,
    icon: icon ? thumbnailUrl(icon.url) : undefined,
  };
}

/** Defaults for every page of a store; pages add their own title, text and address. */
export async function storeMetadata(param: string): Promise<Metadata> {
  const store = await getStoreByParam(param);
  if (!store) return { robots: { index: false } };
  const { description, share, icon } = isSectioned(store) ? await sectionedBrand(store, param) : legacyBrand(store.theme);
  const { SEARCH_CONSOLE: verification } = await loadTrackers(store.id);
  return {
    metadataBase: new URL(await getCanonicalOrigin(store)),
    title: { default: store.seoTitle || store.name, template: `%s | ${store.name}` },
    ...(store.seoDescription || description ? { description: store.seoDescription || description } : {}),
    openGraph: { siteName: store.name, type: "website", ...(share ? { images: [share] } : {}) },
    ...(icon ? { icons: { icon } } : {}),
    ...(verification && !isPreviewParam(param) ? { verification: { google: verification } } : {}),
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
