"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { setCartItemQuantityAction, removeFromCartAction } from "@/lib/actions/cart-actions";

export function CartQuantityForm({
  storeId,
  subdomainParam,
  productId,
  variantId,
  quantity,
  maxQuantity,
}: {
  storeId: string;
  subdomainParam: string;
  productId: string;
  variantId?: string;
  quantity: number;
  maxQuantity: number;
}) {
  const [pending, startTransition] = useTransition();
  const router = useRouter();

  return (
    <div className="flex items-center gap-2">
      <select
        value={quantity}
        disabled={pending}
        onChange={(event) => {
          const formData = new FormData();
          formData.set("quantity", event.target.value);
          startTransition(async () => {
            await setCartItemQuantityAction(storeId, subdomainParam, productId, variantId, formData);
            router.refresh();
          });
        }}
        className="rounded-lg border border-neutral-300 bg-white px-2 py-1 text-sm text-neutral-900"
      >
        {Array.from({ length: Math.min(Math.max(maxQuantity, quantity), 10) }, (_, i) => i + 1).map((n) => (
          <option key={n} value={n}>
            {n}
          </option>
        ))}
      </select>
      <button
        type="button"
        disabled={pending}
        onClick={() => {
          startTransition(async () => {
            await removeFromCartAction(storeId, subdomainParam, productId, variantId, new FormData());
            router.refresh();
          });
        }}
        className="text-xs opacity-60 underline hover:opacity-100"
      >
        Remove
      </button>
    </div>
  );
}
