"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { acknowledgeBagAction, removeFromCartAction, setCartItemQuantityAction } from "@/lib/actions/cart-actions";

type Item = { productId: string; variantId: string | null; optionIds: string[]; note: string | null; name: string };
/** Which line of the bag is meant: the same dish can be there twice with other extras. */
function formOf(item: Item, quantity?: number): FormData {
  const form = new FormData();
  if (item.optionIds.length > 0) form.set("optionIds", item.optionIds.join(","));
  if (item.note) form.set("note", item.note);
  if (quantity !== undefined) form.set("quantity", String(quantity));
  return form;
}
const quiet = "inline-flex min-h-11 items-center text-sm underline underline-offset-4 disabled:opacity-50";

function useQuantity(param: string, item: Item, onChanged?: () => void) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [message, setMessage] = useState<string | null>(null);
  const change = (quantity: number) =>
    start(async () => {
      const result = await setCartItemQuantityAction(param, item.productId, item.variantId ?? undefined, formOf(item, quantity));
      setMessage(result.error ?? result.notice ?? null);
      onChanged?.();
      router.refresh();
    });
  return { pending, message, change };
}

export function BagLineControls({ param, item, quantity, max, onChanged }: { param: string; item: Item; quantity: number; max: number; onChanged?: () => void }) {
  const { pending, message, change } = useQuantity(param, item, onChanged);
  const step = "flex h-11 w-11 items-center justify-center text-lg disabled:opacity-40";
  return (
    <div>
      <div className="flex flex-wrap items-center gap-x-5">
        <div role="group" aria-label={`Quantity of ${item.name}`} className="flex items-center rounded-(--r-corner,0.5rem) border border-current/30">
          <button type="button" className={step} aria-label={`One less of ${item.name}`} disabled={pending || quantity <= 1} onClick={() => change(quantity - 1)}>−</button>
          <output className="w-8 text-center text-sm tabular-nums">{quantity}</output>
          <button type="button" className={step} aria-label={`One more of ${item.name}`} disabled={pending || quantity >= max} onClick={() => change(quantity + 1)}>+</button>
        </div>
        <button type="button" className={quiet} disabled={pending} aria-label={`Remove ${item.name}`} onClick={() => {
          window.dispatchEvent(new CustomEvent("bag:removed", { detail: { ...item, quantity } }));
          change(0);
        }}>Remove</button>
      </div>
      {message && <p role="status" className="text-sm">{message}</p>}
    </div>
  );
}

export function RemoveUnavailable({ param, item }: { param: string; item: Item }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <button type="button" className={quiet} disabled={pending} aria-label={`Remove ${item.name}`} onClick={() => start(async () => {
      await removeFromCartAction(param, item.productId, item.variantId ?? undefined, formOf(item));
      router.refresh();
    })}>Remove</button>
  );
}

/** "Undo" for a removed line. It lives above the list, because the line itself is gone (SF-CART-09). */
export function UndoRemove({ param }: { param: string }) {
  const [item, setItem] = useState<(Item & { quantity: number }) | null>(null);
  const router = useRouter();
  const [pending, start] = useTransition();
  useEffect(() => {
    const listen = (event: Event) => setItem((event as CustomEvent<Item & { quantity: number }>).detail);
    window.addEventListener("bag:removed", listen);
    return () => window.removeEventListener("bag:removed", listen);
  }, []);
  return (
    <div role="status">
      {item && (
        <p className="mb-4 flex flex-wrap items-center gap-x-4 text-sm">
          {item.name} was removed.
          <button type="button" className={quiet} disabled={pending} onClick={() => start(async () => {
            await setCartItemQuantityAction(param, item.productId, item.variantId ?? undefined, formOf(item, item.quantity));
            setItem(null);
            router.refresh();
          })}>Undo</button>
        </p>
      )}
    </div>
  );
}

/** Keeps the messages on the page after the new prices and numbers were saved as "seen". */
export function BagNotices({ param, notices }: { param: string; notices: string[] }) {
  const [shown, setShown] = useState(notices);
  if (notices.length > 0 && notices.join() !== shown.join()) setShown(notices);
  const fresh = notices.join("\n");
  useEffect(() => {
    if (fresh) void acknowledgeBagAction(param);
  }, [fresh, param]);
  return (
    <div role="status">
      {shown.length > 0 && <ul className="mb-6 space-y-1 border-l-2 border-current pl-4 text-sm">{shown.map((n) => <li key={n}>{n}</li>)}</ul>}
    </div>
  );
}
