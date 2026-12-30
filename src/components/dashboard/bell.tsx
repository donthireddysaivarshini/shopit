"use client";

import { Bell as BellIcon } from "lucide-react";
import Link from "next/link";
import { useRef } from "react";
import type { Attention } from "@/lib/attention";

/** What waits for the merchant, on every page of the store. */
export function Bell({ items }: { items: Attention[] }) {
  const box = useRef<HTMLDetailsElement>(null);
  return (
    <details ref={box} className="relative mb-3 border-b border-neutral-100 pb-3 text-sm" onKeyDown={(e) => {
      if (e.key === "Escape" && box.current) box.current.open = false;
    }}>
      <summary className="flex cursor-pointer list-none items-center gap-2.5 rounded-lg px-3 py-2 hover:bg-neutral-100"><BellIcon aria-hidden className="h-4 w-4" />To do{items.length > 0 && <span className="ml-auto rounded-full bg-black px-2 text-xs text-white">{items.length}</span>}</summary>
      <ul className="mt-1 space-y-1">
        {items.length === 0 && <li className="px-3 py-1 text-xs text-neutral-600">Nothing is waiting for you.</li>}
        {items.map((a) => <li key={a.id}><Link href={a.href} prefetch={false} className="block rounded-lg px-3 py-1.5 text-xs hover:bg-neutral-100" onClick={() => box.current && (box.current.open = false)}>{a.problem && <strong>Problem: </strong>}{a.text}</Link></li>)}
      </ul>
    </details>
  );
}
