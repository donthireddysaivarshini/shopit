import Link from "next/link";
import { formatPaise } from "@/lib/money";
import { ProductImage } from "@/components/storefront/product-image";
import type { ProductCardProps } from "@/lib/storefront-types";
import { storefrontPath } from "@/lib/storefront-url";

export function ImageFocusedProductCard({ product, subdomainParam }: ProductCardProps) {
  return (
    <Link
      href={storefrontPath(subdomainParam, `/products/${product.slug}`)}
      className="group relative block overflow-hidden rounded-xl shadow-lift transition-all duration-(--duration-base) ease-out hover:-translate-y-1 hover:shadow-pop"
    >
      <ProductImage src={product.images[0]} alt={product.name} className="aspect-[4/5] w-full" />
      <div className="absolute inset-x-0 bottom-0 bg-linear-to-t from-black/80 via-black/40 to-transparent p-4 pt-10">
        <h3 className="text-sm font-semibold text-white">{product.name}</h3>
        <p className="mt-0.5 text-sm font-bold text-white/90">{formatPaise(product.priceInPaise)}</p>
      </div>
    </Link>
  );
}
