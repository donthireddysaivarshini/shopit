import Link from "next/link";
import { getCart } from "@/lib/cart";
import { storefrontPath } from "@/lib/storefront-url";

export async function CartLink({ storeId, subdomainParam }: { storeId: string; subdomainParam: string }) {
  const items = await getCart(storeId);
  const count = items.reduce((sum, item) => sum + item.quantity, 0);

  return (
    <Link href={storefrontPath(subdomainParam, "/cart")} className="relative text-sm font-medium">
      Cart
      {count > 0 && (
        <span
          className="ml-1 inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1 text-xs font-semibold text-white"
          style={{ background: "var(--store-primary)" }}
        >
          {count}
        </span>
      )}
    </Link>
  );
}
