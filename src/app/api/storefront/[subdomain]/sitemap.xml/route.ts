import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getStoreByParam } from "@/lib/store-resolution";
import { getCanonicalOrigin } from "@/lib/storefront-seo";
import { getManifest } from "@/templates/registry";
import { buildSitemapXml } from "@/lib/seo";

export const dynamic = "force-dynamic";

/** Lists that have something to show. The older templates have no pages for them. */
async function listingUrls(store: { id: string; template: { key: string } }, baseUrl: string) {
  if (!getManifest(store.template.key)) return [];
  const visible = { status: "ACTIVE" as const, isActive: true, deletedAt: null };
  const [categories, collections] = await Promise.all([
    prisma.category.findMany({
      where: { storeId: store.id, isVisible: true, AND: [{ OR: [{ parentId: null }, { parent: { isVisible: true } }] }, { OR: [{ products: { some: visible } }, { children: { some: { isVisible: true, products: { some: visible } } } }] }] },
      select: { slug: true, updatedAt: true },
    }),
    prisma.collection.findMany({ where: { storeId: store.id, isActive: true, products: { some: { product: visible } } }, select: { slug: true, updatedAt: true } }),
  ]);
  return [
    { loc: `${baseUrl}/products` },
    ...(collections.length > 0 ? [{ loc: `${baseUrl}/collections` }] : []),
    ...categories.map((c) => ({ loc: `${baseUrl}/category/${c.slug}`, lastmod: c.updatedAt })),
    ...collections.map((c) => ({ loc: `${baseUrl}/collections/${c.slug}`, lastmod: c.updatedAt })),
  ];
}

export async function GET(
  _request: Request,
  context: { params: Promise<{ subdomain: string }> }
) {
  const { subdomain } = await context.params;
  const store = await getStoreByParam(subdomain);
  if (!store || store.status !== "ACTIVE") {
    return new NextResponse("Not found", { status: 404 });
  }

  const baseUrl = await getCanonicalOrigin(store);
  const [products, pages, policies] = await Promise.all([
    prisma.product.findMany({
      where: { storeId: store.id, isActive: true, deletedAt: null },
      select: { slug: true, updatedAt: true },
      take: 5000,
    }),
    prisma.page.findMany({
      where: { storeId: store.id, isPublished: true },
      select: { slug: true, updatedAt: true },
      take: 200,
    }),
    prisma.policyPage.findMany({
      where: { storeId: store.id, isPublished: true },
      select: { slug: true, updatedAt: true },
    }),
  ]);

  const xml = buildSitemapXml([
    { loc: baseUrl, lastmod: store.updatedAt },
    ...products.map((p) => ({ loc: `${baseUrl}/products/${p.slug}`, lastmod: p.updatedAt })),
    ...pages.map((p) => ({ loc: `${baseUrl}/pages/${p.slug}`, lastmod: p.updatedAt })),
    ...policies.map((p) => ({ loc: `${baseUrl}/policies/${p.slug}`, lastmod: p.updatedAt })),
    { loc: `${baseUrl}/contact` },
    ...(await listingUrls(store, baseUrl)),
  ]);

  return new NextResponse(xml, {
    status: 200,
    headers: { "Content-Type": "application/xml; charset=utf-8" },
  });
}
