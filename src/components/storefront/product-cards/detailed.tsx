import Link from "next/link";
import { formatPaise } from "@/lib/money";
import { ProductImage } from "@/components/storefront/product-image";
import { parseCustomFieldValues } from "@/lib/custom-fields";
import type { ProductCardProps } from "@/lib/storefront-types";
import { storefrontPath } from "@/lib/storefront-url";

function capitalize(key: string): string {
  return key.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

export function DetailedProductCard({ product, subdomainParam, avgRating, reviewCount }: ProductCardProps) {
  const values = parseCustomFieldValues(product.customFields);
  const badges = Object.entries(values)
    .filter(([, value]) => value !== "" && value !== false)
    .slice(0, 2);

  return (
    <Link
      href={storefrontPath(subdomainParam, `/products/${product.slug}`)}
      className="group block rounded-xl border border-current/10 p-3 transition-all duration-(--duration-base) ease-out hover:-translate-y-1 hover:shadow-pop"
    >
      <ProductImage
        src={product.images[0]}
        alt={product.name}
        className="aspect-square w-full rounded-lg transition-shadow duration-(--duration-base) group-hover:shadow-(--store-glow)"
      />
      <div className="mt-3">
        <h3 className="text-sm font-semibold text-current">{product.name}</h3>
        <p className="mt-1 text-sm font-bold" style={{ color: "var(--store-primary)" }}>
          {formatPaise(product.priceInPaise)}
        </p>
        {typeof avgRating === "number" && reviewCount ? (
          <p className="mt-1 text-xs opacity-60">
            ★ {avgRating.toFixed(1)} ({reviewCount})
          </p>
        ) : null}
        {badges.length > 0 && (
          <div className="mt-2 flex flex-wrap gap-1">
            {badges.map(([key, value]) => (
              <span key={key} className="rounded-full bg-current/5 px-2 py-0.5 text-[11px] font-medium opacity-70">
                {capitalize(key)}: {String(value)}
              </span>
            ))}
          </div>
        )}
      </div>
    </Link>
  );
}
