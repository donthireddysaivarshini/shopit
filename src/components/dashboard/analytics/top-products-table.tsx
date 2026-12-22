import { formatPaise } from "@/lib/money";
import type { Product } from "@/generated/prisma/client";

export function TopProductsTable({ rows }: { rows: { product: Product; unitsSold: number }[] }) {
  if (rows.length === 0) {
    return <p className="text-sm text-neutral-500">No sales yet.</p>;
  }

  return (
    <ul className="space-y-3">
      {rows.map(({ product, unitsSold }, i) => (
        <li key={product.id} className="flex items-center justify-between text-sm">
          <span className="flex items-center gap-2">
            <span className="flex h-5 w-5 items-center justify-center rounded-full bg-brand-50 text-xs font-bold text-brand-700">
              {i + 1}
            </span>
            {product.name}
          </span>
          <span className="text-neutral-500">
            {unitsSold} sold · {formatPaise(product.priceInPaise)}
          </span>
        </li>
      ))}
    </ul>
  );
}
