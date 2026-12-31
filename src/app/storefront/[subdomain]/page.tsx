import { notFound } from "next/navigation";
import { getStoreByParam } from "@/lib/store-resolution";
import { pageMetadata } from "@/lib/storefront-seo";
import type { Metadata } from "next";
import { loadThemePage } from "@/lib/themes/page";
import { openingSection } from "@/templates/shared/opening";
import { Sections } from "@/templates/shared/render";

/** Filtered and sorted views stay out of the index and point to the plain page (SF-SEO-03). */
export async function generateMetadata({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}): Promise<Metadata> {
  const filtered = Object.keys(await searchParams).length > 0;
  return { ...pageMetadata({ path: "/" }), ...(filtered ? { robots: { index: false, follow: true } } : {}) };
}

export default async function StorefrontHomePage({
  params,
}: {
  params: Promise<{ subdomain: string }>;
}) {
  const { subdomain } = await params;
  const store = await getStoreByParam(subdomain);
  if (!store) notFound();

  const { sections, ...theme } = await loadThemePage(store, subdomain, "home");
  return (
    <div data-full-width>
      {/* A home page needs one main heading, also when the first section has none. */}
      {!openingSection(sections) && <h1 className="sr-only">{store.name}</h1>}
      <Sections sections={sections} {...theme} />
    </div>
  );
}
