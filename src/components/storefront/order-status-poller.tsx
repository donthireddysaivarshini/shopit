"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

export function OrderStatusPoller({
  subdomainParam,
  orderId,
  initialStatus,
  isCod = false,
}: {
  subdomainParam: string;
  orderId: string;
  initialStatus: string;
  isCod?: boolean;
}) {
  const router = useRouter();
  const [polls, setPolls] = useState(0);

  useEffect(() => {
    if (isCod || initialStatus !== "PENDING_PAYMENT" || polls >= 20) return;

    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/storefront/${subdomainParam}/orders/${orderId}/status`, {
          cache: "no-store",
        });
        if (res.ok) {
          const data = (await res.json()) as { status?: string };
          if (data.status && data.status !== initialStatus) {
            router.refresh();
            return;
          }
        }
      } catch {
        // Retry silently on transient network error
      }
      setPolls((p) => p + 1);
    }, 3000);

    return () => clearTimeout(timer);
  }, [initialStatus, isCod, orderId, polls, router, subdomainParam]);

  if (isCod || initialStatus !== "PENDING_PAYMENT") return null;

  return (
    <p className="mt-2 text-xs opacity-60">
      Auto-checking payment status… ({Math.min(polls + 1, 20)}/20)
    </p>
  );
}
