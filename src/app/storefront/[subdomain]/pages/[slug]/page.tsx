import { notFound, permanentRedirect } from "next/navigation";
import { isPreviewParam } from "@/lib/preview";
import { storefrontPath } from "@/lib/storefront-url";
import Link from "next/link";
import { prisma } from "@/lib/db";
import { RichText } from "@/components/storefront/rich-text";
import { FashionTextPage } from "@/components/storefront/fashion-text-page";
import { isSectioned } from "@/lib/themes/page";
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

  if (isSectioned(store)) {
    return <FashionTextPage store={store} param={subdomain} place="page" title={page.title} text={page.contentMd} updatedAt={page.updatedAt} path={storefrontPath(subdomain, `/pages/${page.slug}`)} />;
  }

  return (
    <div className="mx-auto max-w-3xl px-4 py-12">
      <Link href={storefrontPath(subdomain)} className="text-xs font-semibold text-neutral-500 hover:underline">
        ← Back to {store.name}
      </Link>
      <h1 className="mt-4 text-3xl font-extrabold text-neutral-900">{page.title}</h1>
      <div className="mt-6 rounded-2xl border border-neutral-200 bg-white p-6 text-sm leading-relaxed text-neutral-700">
        <RichText text={page.contentMd} />
      </div>
    </div>
  );
}
