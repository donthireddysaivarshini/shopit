import type { Metadata } from "next";
import { thumbnailUrl } from "@/lib/image-sizes";
import { isDemoStore } from "@/lib/demo-stores";
import { isPreviewParam } from "@/lib/preview";
import { getStoreByParam } from "@/lib/store-resolution";
import { getCanonicalOrigin } from "@/lib/main-address";
import { loadThemePage } from "@/lib/themes/page";
import { openingWords } from "@/templates/shared/opening";
import { loadTrackers } from "@/lib/tracking/load";

export { getCanonicalOrigin } from "@/lib/main-address";

type Brand = { description?: string; share?: string; icon?: string };

/** The first words of the home page, and the pictures the merchant chose for the browser tab and shared links. */
async function sectionedBrand(store: Parameters<typeof loadThemePage>[0], param: string): Promise<Brand> {
  const { globals, sections } = await loadThemePage(store, param, "home");
  const opening = openingWords(sections);
  const { favicon, logo, socialImage } = globals.brand;
  const icon = favicon ?? logo;
  return {
    description: [opening.heading, opening.text].filter(Boolean).join(". ") || undefined,
    share: (socialImage ?? opening.image ?? logo)?.url,
    icon: icon ? thumbnailUrl(icon.url) : undefined,
  };
}

/** Defaults for every page of a store; pages add their own title, text and address. */
export async function storeMetadata(param: string): Promise<Metadata> {
  const store = await getStoreByParam(param);
  if (!store) return { robots: { index: false } };
  const { description, share, icon } = await sectionedBrand(store, param);
  const { SEARCH_CONSOLE: verification } = await loadTrackers(store.id);
  return {
    metadataBase: new URL(await getCanonicalOrigin(store)),
    title: { default: store.seoTitle || store.name, template: `%s | ${store.name}` },
    ...(store.seoDescription || description ? { description: store.seoDescription || description } : {}),
    openGraph: { siteName: store.name, type: "website", ...(share ? { images: [share] } : {}) },
    ...(icon ? { icons: { icon } } : {}),
    ...(verification && !isPreviewParam(param) ? { verification: { google: verification } } : {}),
    ...(isPreviewParam(param) || isDemoStore(store.subdomain) ? { robots: { index: false, follow: false } } : {}),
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
