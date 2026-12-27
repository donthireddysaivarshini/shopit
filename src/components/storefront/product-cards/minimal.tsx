import Link from "next/link";
import { formatPaise } from "@/lib/money";
import { ProductImage } from "@/components/storefront/product-image";
import type { ProductCardProps } from "@/lib/storefront-types";
import { storefrontPath } from "@/lib/storefront-url";

export function MinimalProductCard({ product, subdomainParam }: ProductCardProps) {
  return (
    <Link
      href={storefrontPath(subdomainParam, `/products/${product.slug}`)}
      className="group block transition-transform duration-(--duration-base) ease-out hover:-translate-y-1"
    >
      <ProductImage
        src={product.images[0]}
        alt={product.name}
        className="aspect-square w-full rounded-md transition-shadow duration-(--duration-base) group-hover:shadow-(--store-glow)"
      />
      <div className="mt-3">
        <h3 className="text-sm font-medium text-current">{product.name}</h3>
        <p className="mt-1 text-sm font-semibold" style={{ color: "var(--store-primary)" }}>
          {formatPaise(product.priceInPaise)}
        </p>
      </div>
    </Link>
  );
}
