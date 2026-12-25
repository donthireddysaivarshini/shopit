"use client";

import { useTransition } from "react";
import { deleteCategoryAction } from "@/lib/actions/category-actions";

export function DeleteCategoryButton({ storeId, categoryId }: { storeId: string; categoryId: string }) {
  const [pending, startTransition] = useTransition();

  return (
    <button
      type="button"
      disabled={pending}
      onClick={() => {
        if (!confirm("Delete this category? Products keep their other data but lose this categorization.")) return;
        startTransition(() => deleteCategoryAction(storeId, categoryId));
      }}
      className="text-xs text-neutral-900 hover:underline disabled:opacity-50"
    >
      {pending ? "Deleting..." : "Delete"}
    </button>
  );
}
