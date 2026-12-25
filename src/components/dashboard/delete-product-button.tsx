"use client";

import { useTransition } from "react";
import { deleteProductAction } from "@/lib/actions/product-actions";

export function DeleteProductButton({ storeId, productId }: { storeId: string; productId: string }) {
  const [pending, startTransition] = useTransition();

  return (
    <button
      type="button"
      disabled={pending}
      onClick={() => {
        if (!confirm("Delete this product?")) return;
        startTransition(() => deleteProductAction(storeId, productId));
      }}
      className="text-sm text-neutral-900 hover:underline disabled:opacity-50"
    >
      {pending ? "Deleting..." : "Delete"}
    </button>
  );
}
