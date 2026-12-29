"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { toggleReviewApprovalAction } from "@/lib/actions/storefront-content-actions";

export function ReviewToggle({ storeId, reviewId, isApproved }: { storeId: string; reviewId: string; isApproved: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <button type="button" disabled={pending} className="shrink-0 text-xs underline" onClick={() => start(async () => {
      await toggleReviewApprovalAction(storeId, reviewId, !isApproved);
      router.refresh();
    })}>
      {isApproved ? "Hide review" : "Show review"}
    </button>
  );
}
