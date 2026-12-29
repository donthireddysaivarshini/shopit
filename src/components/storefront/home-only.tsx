"use client";

import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

/** The frame does not know which page it surrounds; the browser does. */
export function HomeOnly({ homePath, children }: { homePath: string; children: ReactNode }) {
  const pathname = usePathname();
  return pathname === homePath || (homePath === "/" && /^\/storefront\/[^/]+$/.test(pathname)) ? children : null;
}
