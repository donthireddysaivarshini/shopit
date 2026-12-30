"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { formatPaise } from "@/lib/money";
import { ProductImage } from "@/components/storefront/product-image";
import { addToCartAction } from "@/lib/actions/cart-actions";
import { track } from "@/lib/tracking/events";
import type { ProductCardProps } from "@/lib/storefront-types";
import { storefrontPath } from "@/lib/storefront-url";

export function QuickAddProductCard({ product, subdomainParam }: ProductCardProps) {
  const [added, setAdded] = useState(false);
  const [pending, startTransition] = useTransition();
  const router = useRouter();

  return (
    <div className="group relative">
      <Link href={storefrontPath(subdomainParam, `/products/${product.slug}`)} className="block">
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
      {product.inventory > 0 && (
        <button
          type="button"
          disabled={pending}
          onClick={() => {
            const formData = new FormData();
            formData.set("quantity", "1");
            startTransition(async () => {
              const result = await addToCartAction(subdomainParam, product.id, formData);
              if (result.error) {
                // Options must be chosen, or the item is gone: the product page explains which.
                router.push(storefrontPath(subdomainParam, `/products/${product.slug}`));
                return;
              }
              if (result.added) track({ type: "cart_item_added", item: result.added });
              setAdded(true);
              router.refresh();
            });
          }}
          className="absolute bottom-14 left-1/2 -translate-x-1/2 translate-y-2 rounded-full px-4 py-1.5 text-xs font-semibold text-white opacity-0 shadow-lift transition-all duration-(--duration-base) ease-bounce group-hover:translate-y-0 group-hover:opacity-100"
          style={{ background: "var(--store-primary)" }}
        >
          {pending ? "Adding..." : added ? "Added ✓" : "Quick add"}
        </button>
      )}
    </div>
  );
}
