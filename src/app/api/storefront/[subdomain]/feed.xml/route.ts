import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getStoreByParam } from "@/lib/store-resolution";
import { getCanonicalOrigin } from "@/lib/storefront-seo";
import { buildProductFeedXml } from "@/lib/seo";
import { isProductInStock } from "@/lib/catalog/sellable";

export async function GET(
  _request: Request,
  context: { params: Promise<{ subdomain: string }> }
) {
  const { subdomain } = await context.params;
  const store = await getStoreByParam(subdomain);
  if (!store || store.status !== "ACTIVE") {
    return new NextResponse("Not found", { status: 404 });
  }

  const products = await prisma.product.findMany({
    where: { storeId: store.id, isActive: true, deletedAt: null },
    take: 5000,
    select: {
      id: true,
      name: true,
      description: true,
      slug: true,
      priceInPaise: true,
      images: true,
      inventory: true,
      trackInventory: true,
      continueSellingOutOfStock: true,
      variants: { select: { isActive: true, inventory: true } },
    },
  });

  const xml = buildProductFeedXml({
    storeName: store.name,
    storeUrl: await getCanonicalOrigin(store),
    products: products.map((p) => ({ ...p, inStock: isProductInStock(p) })),
  });

  return new NextResponse(xml, {
    status: 200,
    headers: { "Content-Type": "application/xml; charset=utf-8" },
  });
}
