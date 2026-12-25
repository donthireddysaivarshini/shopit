"use client";

import { useTransition } from "react";
import { deleteCustomFieldDefinitionAction } from "@/lib/actions/custom-field-actions";

export function DeleteCustomFieldButton({ storeId, definitionId }: { storeId: string; definitionId: string }) {
  const [pending, startTransition] = useTransition();

  return (
    <button
      type="button"
      disabled={pending}
      onClick={() => {
        if (!confirm("Delete this field? Values already saved on products/store will be orphaned.")) return;
        startTransition(() => deleteCustomFieldDefinitionAction(storeId, definitionId));
      }}
      className="text-xs text-neutral-900 hover:underline disabled:opacity-50"
    >
      {pending ? "Deleting..." : "Delete"}
    </button>
  );
}
