import type { CheckoutQuote } from "@/lib/checkout/quote";
import { formatPaise } from "@/lib/money";

type Amounts = { itemsInPaise: number; discountInPaise: number; shippingInPaise: number; codFeeInPaise: number; totalInPaise: number };

/** The same lines in the same order on bag, checkout, confirmation and account (CUSTOMER_STOREFRONT §5.7). */
export function OrderTotals({ amounts, discountName, taxInPaise, split, totalLabel = "Total" }: {
  amounts: Amounts; discountName?: string | null; taxInPaise?: number | null; split?: NonNullable<CheckoutQuote["tax"]>["split"]; totalLabel?: string;
}) {
  const rows: [string, string][] = [["Item total", formatPaise(amounts.itemsInPaise)]];
  if (amounts.discountInPaise > 0) rows.push([`Discount${discountName ? ` (${discountName})` : ""}`, `−${formatPaise(amounts.discountInPaise)}`]);
  rows.push(["Delivery", amounts.shippingInPaise === 0 ? "Free" : formatPaise(amounts.shippingInPaise)]);
  if (amounts.codFeeInPaise > 0) rows.push(["Cash on delivery fee", formatPaise(amounts.codFeeInPaise)]);
  return (
    <div className="text-sm">
      <dl className="space-y-1.5">
        {rows.map(([label, value]) => <div key={label} className="flex justify-between gap-6"><dt>{label}</dt><dd className="tabular-nums">{value}</dd></div>)}
        <div className="flex justify-between gap-6 border-t border-current/20 pt-2 text-base font-semibold"><dt>{totalLabel}</dt><dd className="tabular-nums">{formatPaise(amounts.totalInPaise)}</dd></div>
      </dl>
      {taxInPaise ? (
        <p className="mt-1 text-xs opacity-80">
          Includes GST of {formatPaise(taxInPaise)}
          {split && (split.igstInPaise > 0 ? " (IGST)" : ` (CGST ${formatPaise(split.cgstInPaise)} + SGST ${formatPaise(split.sgstInPaise)})`)}
        </p>
      ) : null}
    </div>
  );
}
