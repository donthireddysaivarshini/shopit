"use client";

import { useRouter } from "next/navigation";
import { useId, useState, useTransition } from "react";
import { applyCouponAction, removeCouponAction } from "@/lib/actions/cart-actions";
import { formatPaise } from "@/lib/money";

/** `code`: the code kept with the bag. The server checks it again on every view. */
export function CouponForm({ param, code, error, note, discount, onChange }: {
  param: string; code: string | null; error: string | null; note: string | null; discount: { code: string; name: string; isAutomatic: boolean; amountInPaise: number; freeShipping: boolean } | null; onChange?: () => void;
}) {
  const id = useId();
  const router = useRouter();
  const [text, setText] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const done = () => {
    router.refresh();
    onChange?.();
  };
  /** Not a <form>: at the checkout this stands inside the form of the order. */
  const apply = () =>
    start(async () => {
      const result = await applyCouponAction(param, text);
      setMessage(result.error);
      if (!result.error) {
        setText("");
        done();
      }
    });
  const saves = discount && (discount.freeShipping ? "delivery is free" : `you save ${formatPaise(discount.amountInPaise)}`);
  const used = code !== null && !error && discount?.code === code;

  return (
    <div className="space-y-2 text-sm">
      {discount && !used && <p>{discount.name}: {saves}.</p>}
      {code && !error ? (
        <p className="flex flex-wrap items-center gap-x-4">
          <span role="status">{used ? <>Coupon {code} applied, {saves}.</> : note}</span>
          <button type="button" disabled={pending} className="inline-flex min-h-11 items-center underline underline-offset-4" onClick={() => start(async () => {
            await removeCouponAction(param);
            setMessage(null);
            done();
          })}>Remove code</button>
        </p>
      ) : (
        <div>
          <label htmlFor={id} className="mb-1 block">Coupon code</label>
          <div className="flex gap-2">
            <input id={id} value={text} onChange={(e) => setText(e.target.value.toUpperCase())} onKeyDown={(e) => {
              if (e.key !== "Enter") return;
              e.preventDefault();
              if (text.trim()) apply();
            }} maxLength={50} autoComplete="off" autoCapitalize="characters" aria-describedby={`${id}-message`} className="h-11 min-w-0 flex-1 rounded-(--r-corner,0.5rem) border border-current/30 bg-transparent px-3 text-base uppercase" />
            <button type="button" disabled={pending || !text.trim()} onClick={apply} className="h-11 rounded-(--r-button,0.5rem) border border-current px-5 disabled:opacity-50">{pending ? "Checking..." : "Apply"}</button>
          </div>
          <p id={`${id}-message`} role="alert" className="mt-1">{message ?? (code && error ? `${code}: ${error}` : null)}</p>
        </div>
      )}
    </div>
  );
}
