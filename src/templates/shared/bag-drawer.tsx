"use client";

import { X } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { BagLineControls } from "@/components/storefront/bag-client";
import { ProductImage } from "@/components/storefront/product-image";
import { getBagAction, type BagView } from "@/lib/actions/cart-actions";
import { formatPaise } from "@/lib/money";
import { BAG_OPEN, useShop } from "./shop-client";

/** The bag beside the page: what is in it, change it, pay. The bag page stays for codes and delivery costs. */
export function BagDrawer({ checkoutHref, name }: { checkoutHref: string; /** "bag", "cart" or "order", as the template says it. */ name: string }) {
  const shop = useShop();
  const dialog = useRef<HTMLDialogElement>(null);
  const pathname = usePathname();
  const [bag, setBag] = useState<BagView | null>(null);
  const param = shop?.param;
  const load = useCallback(async () => {
    if (param) setBag(await getBagAction(param).catch(() => null));
  }, [param]);
  useEffect(() => {
    const open = () => {
      dialog.current?.showModal();
      void load();
    };
    window.addEventListener(BAG_OPEN, open);
    return () => window.removeEventListener(BAG_OPEN, open);
  }, [load]);
  const close = () => dialog.current?.close();
  useEffect(() => dialog.current?.close(), [pathname]);
  if (!shop) return null;
  return (
    <dialog ref={dialog} aria-label={`Your ${name}`} onClick={(e) => e.target === e.currentTarget && close()} className="m-0 ml-auto h-dvh max-h-none w-full max-w-md bg-(--c-bg) p-0 text-(--c-text) backdrop:bg-black/50">
      <div className="flex h-full flex-col">
        <div className="flex items-center justify-between border-b border-(--c-border) px-5 py-3">
          <h2 className="text-lg font-medium">Your {name}</h2>
          <button type="button" aria-label="Close" className="-mr-2 flex h-11 w-11 items-center justify-center" onClick={close}><X aria-hidden className="h-5 w-5" /></button>
        </div>
        <div className="flex-1 overflow-y-auto px-5" aria-live="polite">
          {bag === null ? <p className="py-6 text-sm">Loading...</p> : bag.lines.length === 0 ? <p className="py-6 text-sm">There is nothing in it yet.</p> : (
            <ul className="divide-y divide-(--c-border)">
              {bag.lines.map((line) => (
                <li key={line.key} className="grid grid-cols-[4.5rem_1fr_auto] gap-x-4 py-4">
                  <ProductImage src={line.imageUrl ?? undefined} alt={line.imageAlt} className="aspect-square w-18 rounded-(--r-corner) object-cover" />
                  <div className="min-w-0">
                    <Link href={line.href} onClick={close} className="text-sm font-medium underline-offset-4 hover:underline">{line.name}</Link>
                    {line.label && <p className="text-xs text-(--c-muted)">{line.label}</p>}
                    {line.note && <p className="text-xs italic">“{line.note}”</p>}
                    <BagLineControls param={shop.param} item={line} quantity={line.quantity} max={line.max} onChanged={() => void load()} />
                  </div>
                  <p className="text-sm font-medium tabular-nums">{formatPaise(line.unitPriceInPaise * line.quantity)}</p>
                </li>
              ))}
            </ul>
          )}
          {bag?.hasProblems && <p className="py-3 text-sm">Something changed or is no longer available. <Link href={shop.cartHref} onClick={close} className="underline">See the details</Link>.</p>}
        </div>
        {bag && bag.lines.length > 0 && (
          <div className="space-y-3 border-t border-(--c-border) p-5">
            <p className="flex justify-between font-medium"><span>Items</span><span className="tabular-nums">{formatPaise(bag.itemsInPaise)}</span></p>
            <p className="text-xs text-(--c-muted)">Delivery and discounts come next.</p>
            <Link href={checkoutHref} onClick={close} className="flex min-h-12 items-center justify-center rounded-(--r-button) bg-(--c-primary) px-6 text-sm font-medium text-(--c-primary-text)">Checkout</Link>
            <Link href={shop.cartHref} onClick={close} className="flex min-h-11 items-center justify-center text-sm underline underline-offset-4">View {name} and add a code</Link>
          </div>
        )}
      </div>
    </dialog>
  );
}
