"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { markMessageReadAction } from "@/lib/actions/storefront-content-actions";

export function MessageReadButton({ storeId, messageId, isRead }: { storeId: string; messageId: string; isRead: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <button type="button" disabled={pending} className="text-xs underline" onClick={() => start(async () => {
      await markMessageReadAction(storeId, messageId, !isRead);
      router.refresh();
    })}>{isRead ? "Mark as new" : "Mark as read"}</button>
  );
}
