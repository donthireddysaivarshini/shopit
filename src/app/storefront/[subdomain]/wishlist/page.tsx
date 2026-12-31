import Link from "next/link";
import { storefrontPath } from "@/lib/storefront-url";
import { notFound } from "next/navigation";
import { getStoreByParam } from "@/lib/store-resolution";
import { PRIVATE_PAGE } from "@/lib/storefront-seo";
import { findProductCards } from "@/lib/catalog/product-cards";
import { loadThemePage } from "@/lib/themes/page";
import { ProductGrid as ThemeGrid } from "@/templates/shared/cards";
import { getWishlist } from "@/lib/wishlist";

export const metadata = { ...PRIVATE_PAGE, title: "Wishlist" };

export default async function WishlistPage({ params }: { params: Promise<{ subdomain: string }> }) {
  const { subdomain } = await params;
  const store = await getStoreByParam(subdomain);
  if (!store) notFound();

  const ids = await getWishlist(store.id);
  if (ids.length > 0) {
    const [cards, { globals }] = await Promise.all([findProductCards(store.id, subdomain, { where: { id: { in: ids } }, take: ids.length }), loadThemePage(store, subdomain, "search")]);
    if (cards.length > 0) {
      return (
        <div>
          <h1 className="mb-8 text-2xl font-semibold">Your wishlist</h1>
          <ThemeGrid products={cards.sort((a, b) => ids.indexOf(b.id) - ids.indexOf(a.id))} globals={globals} />
        </div>
      );
    }
  }

  return (
    <div>
      <h1 className="mb-6 text-2xl font-semibold">Your wishlist</h1>
      <div className="space-y-4">
        <p className="text-sm opacity-70">Nothing saved yet.</p>
        <Link href={storefrontPath(subdomain)} className="text-sm font-medium underline">
          Continue shopping
        </Link>
      </div>
    </div>
  );
}
