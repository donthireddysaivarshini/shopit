import type { Product } from "@/generated/prisma/client";
import { getProductCardComponent } from "@/lib/card-style-registry";
import type { StoreWithTemplate } from "@/lib/storefront-types";

export function ProductGrid({
  store,
  subdomainParam,
  products,
  ratings,
  className,
}: {
  store: Pick<StoreWithTemplate, "productCardStyle">;
  subdomainParam: string;
  products: Product[];
  ratings?: Record<string, { avg: number; count: number }>;
  className?: string;
}) {
  const CardComponent = getProductCardComponent(store.productCardStyle);

  return (
    <div className={className ?? "grid grid-cols-2 gap-x-6 gap-y-10 sm:grid-cols-4"}>
      {products.map((product) => (
        <CardComponent
          key={product.id}
          product={product}
          subdomainParam={subdomainParam}
          avgRating={ratings?.[product.id]?.avg}
          reviewCount={ratings?.[product.id]?.count}
        />
      ))}
    </div>
  );
}
