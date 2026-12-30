"use client";

import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { clearCartAction } from "@/lib/actions/cart-actions";

export function ClearCartOnPaid({
  subdomainParam,
  isPaid,
}: {
  subdomainParam: string;
  isPaid: boolean;
}) {
  const ranRef = useRef(false);
  const router = useRouter();

  useEffect(() => {
    if (!isPaid || ranRef.current) return;
    ranRef.current = true;
    window.dispatchEvent(new Event("shop:order-confirmed"));
    void clearCartAction(subdomainParam).then(() => {
      router.refresh();
    });
  }, [isPaid, subdomainParam, router]);

  return null;
}
