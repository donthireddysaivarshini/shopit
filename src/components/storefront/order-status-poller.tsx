"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

/** While an order waits for its payment, the page asks every 3 seconds for a minute, then every 15 seconds for ten. */
export function OrderStatusPoller({ orderId, status, paymentStatus }: { orderId: string; status: string; paymentStatus: string }) {
  const router = useRouter();
  useEffect(() => {
    if (status !== "PENDING_PAYMENT") return;
    let [asked, timer] = [0, undefined as ReturnType<typeof setTimeout> | undefined];
    const ask = async () => {
      asked += 1;
      const now = await fetch(`/api/orders/${orderId}/status`, { cache: "no-store" }).then((r) => (r.ok ? (r.json() as Promise<{ status?: string; paymentStatus?: string }>) : null), () => null);
      if (now?.status && (now.status !== status || now.paymentStatus !== paymentStatus)) router.refresh();
      else if (asked < 60) timer = setTimeout(ask, asked < 20 ? 3000 : 15_000);
    };
    timer = setTimeout(ask, 3000);
    return () => clearTimeout(timer);
  }, [orderId, paymentStatus, router, status]);
  return null;
}
