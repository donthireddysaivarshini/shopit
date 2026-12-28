"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { removeFromCartAction } from "@/lib/actions/cart-actions";

export function RemoveCartLineButton({
  storeId,
  subdomainParam,
  productId,
  variantId,
  label,
}: {
  storeId: string;
  subdomainParam: string;
  productId: string;
  variantId?: string;
  label: string;
}) {
  const [pending, startTransition] = useTransition();
  const router = useRouter();

  return (
    <button
      type="button"
      disabled={pending}
      aria-label={`Remove ${label}`}
      onClick={() =>
        startTransition(async () => {
          await removeFromCartAction(storeId, subdomainParam, productId, variantId, new FormData());
          router.refresh();
        })
      }
      className="shrink-0 text-xs underline opacity-70 hover:opacity-100"
    >
      {pending ? "Removing..." : "Remove"}
    </button>
  );
}
