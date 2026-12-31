import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ThemeProductPage, themeProductMetadata } from "@/components/storefront/theme-product";
import { getStoreByParam } from "@/lib/store-resolution";

export async function generateMetadata({ params }: { params: Promise<{ subdomain: string; slug: string }> }): Promise<Metadata> {
  const { subdomain, slug } = await params;
  const store = await getStoreByParam(subdomain);
  return store ? themeProductMetadata(store, slug) : {};
}

export default async function StorefrontProductPage({
  params,
  searchParams,
}: {
  params: Promise<{ subdomain: string; slug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { subdomain, slug } = await params;
  const store = await getStoreByParam(subdomain);
  if (!store) notFound();
  return <ThemeProductPage store={store} param={subdomain} slug={slug} searchParams={await searchParams} />;
}
