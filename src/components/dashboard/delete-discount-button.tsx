"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { deleteDiscountAction } from "@/lib/actions/discount-actions";

export function DeleteDiscountButton({ storeId, discountId, code }: { storeId: string; discountId: string; code: string }) {
  const router = useRouter();
  const [sure, setSure] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  if (error) return <span role="alert" className="text-xs">{error}</span>;
  return (
    <button type="button" disabled={pending} aria-label={sure ? `Yes, delete ${code}` : `Delete ${code}`} className="text-xs underline" onClick={() => (sure ? start(async () => {
      setError((await deleteDiscountAction(storeId, discountId)).error);
      router.refresh();
    }) : setSure(true))}>{sure ? "Yes, delete" : "Delete"}</button>
  );
}
