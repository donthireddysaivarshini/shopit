"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import clsx from "clsx";
import { toggleWishlistAction } from "@/lib/actions/wishlist-actions";

export function WishlistButton({
  subdomainParam,
  productId,
  isWishlisted,
}: {
  subdomainParam: string;
  productId: string;
  isWishlisted: boolean;
}) {
  const [pending, startTransition] = useTransition();
  const router = useRouter();

  return (
    <button
      type="button"
      disabled={pending}
      onClick={() => {
        startTransition(async () => {
          await toggleWishlistAction(subdomainParam, productId);
          router.refresh();
        });
      }}
      aria-pressed={isWishlisted}
      className={clsx(
        "inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm font-medium transition-all duration-(--duration-fast) ease-out disabled:opacity-60",
        isWishlisted ? "border-transparent bg-current/10" : "border-current/20 hover:border-current/40"
      )}
    >
      <span aria-hidden>{isWishlisted ? "♥" : "♡"}</span>
      {isWishlisted ? "Saved" : "Save"}
    </button>
  );
}
