"use client";

import { useTransition } from "react";
import { toggleDiscountActiveAction } from "@/lib/actions/discount-actions";

export function ToggleDiscountButton({
  storeId,
  discountId,
  isActive,
}: {
  storeId: string;
  discountId: string;
  isActive: boolean;
}) {
  const [pending, startTransition] = useTransition();

  return (
    <button
      type="button"
      disabled={pending}
      onClick={() => startTransition(() => toggleDiscountActiveAction(storeId, discountId))}
      className="text-xs font-medium text-neutral-600 hover:underline disabled:opacity-50"
    >
      {pending ? "..." : isActive ? "Deactivate" : "Activate"}
    </button>
  );
}
