"use client";

import { useTransition } from "react";
import { deletePageAction } from "@/lib/actions/page-actions";

export function DeletePageButton({ storeId, pageId, title, menus }: { storeId: string; pageId: string; title: string; menus: string[] }) {
  const [pending, start] = useTransition();
  return (
    <button
      type="button" aria-label={`Delete ${title}`} disabled={pending} className="text-xs underline"
      onClick={() => {
        if (!confirm(`Delete "${title}"?${menus.length > 0 ? ` The link in ${menus.join(" and ")} will no longer be shown.` : ""}`)) return;
        start(async () => {
          const { error } = await deletePageAction(storeId, pageId);
          if (error) alert(error);
        });
      }}
    >
      Delete
    </button>
  );
}
