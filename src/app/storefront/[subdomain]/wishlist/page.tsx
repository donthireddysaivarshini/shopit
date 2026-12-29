import Link from "next/link";
import { storefrontPath } from "@/lib/storefront-url";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { getStoreByParam } from "@/lib/store-resolution";
import { SELLABLE_PRODUCT_WHERE } from "@/lib/catalog/sellable";
import { PRIVATE_PAGE } from "@/lib/storefront-seo";
import { findProductCards } from "@/lib/catalog/product-cards";
import { isSectioned, loadThemePage } from "@/lib/themes/page";
import { ProductGrid as FashionGrid } from "@/templates/fashion/ui";
import { getWishlist } from "@/lib/wishlist";
import { ProductGrid } from "@/components/storefront/discovery/product-grid";

export const metadata = { ...PRIVATE_PAGE, title: "Wishlist" };

export default async function WishlistPage({ params }: { params: Promise<{ subdomain: string }> }) {
  const { subdomain } = await params;
  const store = await getStoreByParam(subdomain);
  if (!store) notFound();

  const ids = await getWishlist(store.id);
  if (isSectioned(store) && ids.length > 0) {
    const [cards, { globals }] = await Promise.all([findProductCards(store.id, subdomain, { where: { id: { in: ids } }, take: ids.length }), loadThemePage(store, subdomain, "search")]);
    if (cards.length > 0) {
      return (
        <div>
          <h1 className="mb-8 text-2xl font-semibold">Your wishlist</h1>
          <FashionGrid products={cards.sort((a, b) => ids.indexOf(b.id) - ids.indexOf(a.id))} globals={globals} />
        </div>
      );
    }
  }
  const products = ids.length > 0 ? await prisma.product.findMany({ where: { ...SELLABLE_PRODUCT_WHERE, id: { in: ids }, storeId: store.id } }) : [];

  return (
    <div>
      <h1 className="mb-6 text-2xl font-semibold">Your wishlist</h1>
      {products.length === 0 ? (
        <div className="space-y-4">
          <p className="text-sm opacity-70">Nothing saved yet.</p>
          <Link href={storefrontPath(subdomain)} className="text-sm font-medium underline">
            Continue shopping
          </Link>
        </div>
      ) : (
        <ProductGrid store={store} subdomainParam={subdomain} products={products} />
      )}
    </div>
  );
}
