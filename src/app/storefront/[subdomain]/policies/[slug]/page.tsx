import { notFound } from "next/navigation";
import { storefrontPath } from "@/lib/storefront-url";
import { prisma } from "@/lib/db";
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
  const policy = store
    ? await prisma.policyPage.findFirst({ where: { storeId: store.id, slug, isPublished: true } })
    : null;
  if (!policy) return {};
  return pageMetadata({ title: policy.seoTitle || policy.title, description: policy.seoDescription || plainExcerpt(policy.contentMd), path: `/policies/${policy.slug}` });
}

export default async function StorefrontPolicyPage({
  params,
}: {
  params: Promise<{ subdomain: string; slug: string }>;
}) {
  const { subdomain, slug } = await params;
  const store = await getStoreByParam(subdomain);
  if (!store) notFound();

  const policy = await prisma.policyPage.findUnique({
    where: { storeId_slug: { storeId: store.id, slug } },
  });
  if (!policy || !policy.isPublished) notFound();

  return <ThemeTextPage store={store} param={subdomain} place="policy" title={policy.title} text={policy.contentMd} updatedAt={policy.updatedAt} path={storefrontPath(subdomain, `/policies/${policy.slug}`)} />;
}
