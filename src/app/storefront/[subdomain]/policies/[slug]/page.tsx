import { notFound } from "next/navigation";
import { storefrontPath } from "@/lib/storefront-url";
import Link from "next/link";
import { prisma } from "@/lib/db";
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
  return pageMetadata({ title: policy.title, description: plainExcerpt(policy.contentMd), path: `/policies/${policy.slug}` });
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

  return (
    <div className="mx-auto max-w-3xl px-4 py-12">
      <Link href={storefrontPath(subdomain)} className="text-xs font-semibold text-neutral-500 hover:underline">
        ← Back to {store.name}
      </Link>
      <h1 className="mt-4 text-3xl font-extrabold text-neutral-900">{policy.title}</h1>
      <div className="mt-6 whitespace-pre-line rounded-2xl border border-neutral-200 bg-white p-6 text-sm leading-relaxed text-neutral-700">
        {policy.contentMd}
      </div>
    </div>
  );
}
