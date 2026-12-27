import Link from "next/link";
import { getWishlist } from "@/lib/wishlist";
import { storefrontPath } from "@/lib/storefront-url";

export async function WishlistLink({ storeId, subdomainParam }: { storeId: string; subdomainParam: string }) {
  const ids = await getWishlist(storeId);

  return (
    <Link href={storefrontPath(subdomainParam, "/wishlist")} className="relative text-sm font-medium">
      Wishlist
      {ids.length > 0 && (
        <span
          className="ml-1 inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1 text-xs font-semibold text-white"
          style={{ background: "var(--store-primary)" }}
        >
          {ids.length}
        </span>
      )}
    </Link>
  );
}
