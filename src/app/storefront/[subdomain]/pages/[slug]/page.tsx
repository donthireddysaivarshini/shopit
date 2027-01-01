import { notFound, permanentRedirect } from "next/navigation";
import { isPreviewParam } from "@/lib/preview";
import { storefrontPath } from "@/lib/storefront-url";
import { prisma } from "@/lib/db";
import { toResolvedImage } from "@/lib/catalog/product-cards";
import { ThemeTextPage } from "@/components/storefront/theme-text-page";
import { getStoreByParam } from "@/lib/store-resolution";
import { pageMetadata, plainExcerpt } from "@/lib/storefront-seo";
import type { Metadata } from "next";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ subdomain: string; slug: string }>;
}): Promise<Metadata> {
  const { subdomain, slug } = await params;
  const store = await getStoreByParam(subdomain);
  const page = store
    ? await prisma.page.findFirst({ where: { storeId: store.id, slug, isPublished: true } })
    : null;
  if (!page) return {};
  return pageMetadata({ title: page.seoTitle || page.title, description: page.seoDescription || plainExcerpt(page.contentMd), path: `/pages/${page.slug}` });
}

export default async function StorefrontCmsPage({
  params,
}: {
  params: Promise<{ subdomain: string; slug: string }>;
}) {
  const { subdomain, slug } = await params;
  const store = await getStoreByParam(subdomain);
  if (!store) notFound();

  const page = await prisma.page.findUnique({
    where: { storeId_slug: { storeId: store.id, slug } },
  });
  // The team sees drafts in the preview.
  if (!page || (!page.isPublished && !isPreviewParam(subdomain))) {
    const moved = page ? null : await prisma.slugRedirect.findUnique({ where: { storeId_entityType_oldSlug: { storeId: store.id, entityType: "PAGE", oldSlug: slug } } });
    if (moved) permanentRedirect(storefrontPath(subdomain, `/pages/${moved.newSlug}`));
    notFound();
  }

  const photo = page.imageMediaId ? await prisma.mediaAsset.findFirst({ where: { id: page.imageMediaId, storeId: store.id } }) : null;
  return <ThemeTextPage store={store} param={subdomain} place="page" title={page.title} text={page.contentMd} photo={photo && { image: toResolvedImage(photo), place: page.imagePlace }} updatedAt={page.updatedAt} path={storefrontPath(subdomain, `/pages/${page.slug}`)} />;
}
