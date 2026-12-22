"use client";

import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { clearCartAction } from "@/lib/actions/cart-actions";

export function ClearCartOnPaid({
  storeId,
  subdomainParam,
  isPaid,
}: {
  storeId: string;
  subdomainParam: string;
  isPaid: boolean;
}) {
  const ranRef = useRef(false);
  const router = useRouter();

  useEffect(() => {
    if (!isPaid || ranRef.current) return;
    ranRef.current = true;
    void clearCartAction(storeId, subdomainParam).then(() => {
      router.refresh();
    });
  }, [isPaid, storeId, subdomainParam, router]);

  return null;
}
