import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getStoreByParam } from "@/lib/store-resolution";
import { getCanonicalOrigin } from "@/lib/storefront-seo";
import { buildSitemapXml } from "@/lib/seo";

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
  ]);

  return new NextResponse(xml, {
    status: 200,
    headers: { "Content-Type": "application/xml; charset=utf-8" },
  });
}
