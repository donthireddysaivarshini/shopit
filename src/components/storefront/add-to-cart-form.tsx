"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { addToCartAction } from "@/lib/actions/cart-actions";
import { track } from "@/lib/tracking/events";
import { Button } from "@/components/ui/button";

export function AddToCartForm({
  subdomainParam,
  productId,
  variantId,
  maxQuantity,
}: {
  subdomainParam: string;
  productId: string;
  variantId?: string;
  maxQuantity: number;
}) {
  const [quantity, setQuantity] = useState(1);
  const [added, setAdded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const router = useRouter();

  if (maxQuantity <= 0) {
    return <p className="text-sm font-medium text-neutral-900">Out of stock</p>;
  }

  return (
    <div className="flex flex-wrap items-center gap-3">
      <select
        value={quantity}
        onChange={(event) => setQuantity(Number(event.target.value))}
        className="rounded-xl border border-neutral-300 px-2 py-2.5 text-sm focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/30"
      >
        {Array.from({ length: Math.min(maxQuantity, 10) }, (_, i) => i + 1).map((n) => (
          <option key={n} value={n}>
            Qty {n}
          </option>
        ))}
      </select>
      <Button
        type="button"
        disabled={pending}
        onClick={() => {
          const formData = new FormData();
          formData.set("quantity", String(quantity));
          if (variantId) formData.set("variantId", variantId);
          startTransition(async () => {
            const result = await addToCartAction(subdomainParam, productId, formData);
            if (result.added) track({ type: "cart_item_added", item: result.added });
            setError(result.error);
            setAdded(result.error === null);
            router.refresh();
          });
        }}
      >
        {pending ? "Adding..." : added ? "Added ✓" : "Add to cart"}
      </Button>
      {error && (
        <p role="alert" className="w-full text-sm font-medium">
          {error}
        </p>
      )}
    </div>
  );
}
