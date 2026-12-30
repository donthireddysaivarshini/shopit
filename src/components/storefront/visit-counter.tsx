"use client";

import { usePathname } from "next/navigation";
import { useEffect } from "react";

/** Tells the store which page was opened, for its own visitor numbers. */
export function VisitCounter() {
  const pathname = usePathname();
  useEffect(() => {
    void fetch("/api/events", { method: "POST", keepalive: true, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ path: pathname }) }).catch(() => undefined);
  }, [pathname]);
  return null;
}
