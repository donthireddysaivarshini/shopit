import Link from "next/link";
import type { Product } from "@/generated/prisma/client";

export function LowStockAlerts({ storeId, products }: { storeId: string; products: Product[] }) {
  if (products.length === 0) {
    return <p className="text-sm text-neutral-500">Everything&apos;s well stocked.</p>;
  }

  return (
    <ul className="space-y-3">
      {products.map((product) => (
        <li key={product.id} className="flex items-center justify-between text-sm">
          <Link href={`/dashboard/stores/${storeId}/products/${product.id}`} className="font-medium text-neutral-900 hover:underline">
            {product.name}
          </Link>
          <span className="rounded-full bg-neutral-50 px-2 py-0.5 text-xs font-semibold text-neutral-900 ring-1 ring-inset ring-neutral-300">
            {product.inventory} left
          </span>
        </li>
      ))}
    </ul>
  );
}
