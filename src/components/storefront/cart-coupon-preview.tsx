"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { previewCouponAction, type CouponPreviewResult } from "@/lib/actions/shopper-actions";
import { formatPaise } from "@/lib/money";
import { storefrontPath } from "@/lib/storefront-url";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export function CartSummaryPanel({
  storeId,
  subdomainParam,
  subtotalInPaise,
  freeShippingThresholdInPaise,
  flatShippingInPaise,
}: {
  storeId: string;
  subdomainParam: string;
  subtotalInPaise: number;
  freeShippingThresholdInPaise: number;
  flatShippingInPaise: number;
}) {
  const [code, setCode] = useState("");
  const [preview, setPreview] = useState<CouponPreviewResult | null>(null);
  const [pending, startTransition] = useTransition();

  const remainingForFreeShipping = Math.max(0, freeShippingThresholdInPaise - subtotalInPaise);
  const freeShippingProgress =
    freeShippingThresholdInPaise > 0
      ? Math.min(100, Math.round((subtotalInPaise / freeShippingThresholdInPaise) * 100))
      : 100;
  const unlockedFreeShipping = freeShippingThresholdInPaise <= 0 || remainingForFreeShipping === 0;
  const discountInPaise = preview?.valid ? preview.discountInPaise : 0;
  const estimatedShipping = unlockedFreeShipping ? 0 : flatShippingInPaise;
  const estimatedTotal = Math.max(0, subtotalInPaise - discountInPaise) + estimatedShipping;
  const checkoutHref = preview?.valid
    ? storefrontPath(subdomainParam, `/checkout?coupon=${encodeURIComponent(preview.code)}`)
    : storefrontPath(subdomainParam, "/checkout");

  return (
    <div className="space-y-4 rounded-xl border border-current/15 p-4">
      {freeShippingThresholdInPaise > 0 && (
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-xs font-medium">
            {unlockedFreeShipping ? (
              <span className="text-neutral-900">You unlocked free shipping!</span>
            ) : (
              <span>Add {formatPaise(remainingForFreeShipping)} more for free shipping</span>
            )}
            <span className="opacity-60">{freeShippingProgress}%</span>
          </div>
          <div className="h-2 w-full overflow-hidden rounded-full bg-current/10">
            <div
              className="h-full rounded-full transition-all duration-300"
              style={{
                width: `${freeShippingProgress}%`,
                background: unlockedFreeShipping ? "#10b981" : "var(--store-primary)",
              }}
            />
          </div>
        </div>
      )}

      <div className="flex gap-2">
        <Input
          aria-label="Coupon code"
          placeholder="Coupon code (e.g. WELCOME10)"
          value={code}
          onChange={(e) => setCode(e.target.value.toUpperCase())}
          className="bg-white uppercase text-neutral-900"
        />
        <Button
          type="button"
          variant="secondary"
          disabled={pending || !code.trim()}
          onClick={() => {
            startTransition(async () => {
              const res = await previewCouponAction(storeId, code, subtotalInPaise);
              setPreview(res);
            });
          }}
        >
          {pending ? "Checking..." : "Apply"}
        </Button>
      </div>

      {preview && (
        <p className={`text-xs font-medium ${preview.valid ? "text-neutral-900" : "text-neutral-900"}`}>
          {preview.valid
            ? `Coupon ${preview.code} applied (${preview.label}) — saves ${formatPaise(preview.discountInPaise)}`
            : preview.error}
        </p>
      )}

      <div className="space-y-1.5 border-t border-current/10 pt-3 text-sm">
        <div className="flex justify-between">
          <span className="opacity-70">Subtotal</span>
          <span>{formatPaise(subtotalInPaise)}</span>
        </div>
        {discountInPaise > 0 && preview?.valid && (
          <div className="flex justify-between text-neutral-900">
            <span>Discount ({preview.code})</span>
            <span>-{formatPaise(discountInPaise)}</span>
          </div>
        )}
        <div className="flex justify-between">
          <span className="opacity-70">Shipping</span>
          <span>{estimatedShipping === 0 ? "Free" : formatPaise(estimatedShipping)}</span>
        </div>
        <div className="flex justify-between border-t border-current/10 pt-2 text-base font-semibold">
          <span>Estimated total</span>
          <span>{formatPaise(estimatedTotal)}</span>
        </div>
      </div>

      <Link href={checkoutHref} className="block">
        <Button className="w-full">Checkout</Button>
      </Link>
    </div>
  );
}
