import type { Product } from "@/generated/prisma/client";
import { ProductGrid } from "@/components/storefront/discovery/product-grid";
import type { StoreWithTemplate } from "@/lib/storefront-types";

export function RelatedProducts({
  store,
  products,
  subdomainParam,
  heading = "You might also like",
}: {
  store: Pick<StoreWithTemplate, "productCardStyle">;
  products: Product[];
  subdomainParam: string;
  heading?: string;
}) {
  if (products.length === 0) return null;

  return (
    <section className="mt-20">
      <h2 className="mb-6 text-lg font-bold">{heading}</h2>
      <ProductGrid store={store} subdomainParam={subdomainParam} products={products} />
    </section>
  );
}
