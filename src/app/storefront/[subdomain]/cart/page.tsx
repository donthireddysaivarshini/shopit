import Link from "next/link";
import { notFound } from "next/navigation";
import { accountButton } from "@/components/storefront/account-styles";
import { BagLineControls, BagNotices, RemoveUnavailable, UndoRemove } from "@/components/storefront/bag-client";
import { CouponForm } from "@/components/storefront/coupon-form";
import { OrderTotals } from "@/components/storefront/order-totals";
import { TrackOnOpen } from "@/components/storefront/track-event";
import { ProductImage } from "@/components/storefront/product-image";
import { getCoupon } from "@/lib/cart";
import { loadBag } from "@/lib/checkout/bag";
import { quoteBag } from "@/lib/checkout/quote";
import { formatPaise } from "@/lib/money";
import { servedText } from "@/lib/ordering/hours";
import { getAuthenticatedShopper } from "@/lib/shopper-auth";
import { getStoreByParam } from "@/lib/store-resolution";
import { PRIVATE_PAGE } from "@/lib/storefront-seo";
import { storefrontPath } from "@/lib/storefront-url";
import { isSectioned, loadThemePage } from "@/lib/themes/page";
import { Sections } from "@/templates/fashion/render";
import { Container } from "@/templates/fashion/ui";

export const metadata = { ...PRIVATE_PAGE, title: "Your cart" };

export default async function CartPage({ params }: { params: Promise<{ subdomain: string }> }) {
  const { subdomain } = await params;
  const store = await getStoreByParam(subdomain);
  if (!store) notFound();
  const [bag, code, shopper] = await Promise.all([loadBag(store), getCoupon(store.id), getAuthenticatedShopper(store.id)]);
  const quote = await quoteBag(store, bag, { code, buyer: { customerId: shopper?.id ?? null, email: shopper?.emailNormalized ?? null, phone: shopper?.phone ?? null } });
  const to = (path: string) => storefrontPath(subdomain, path);
  const missing = quote.missingForFreeShippingInPaise;
  const net = quote.totals.itemsInPaise - quote.totals.discountInPaise;
  // In the fashion template the merchant arranges this page in the editor, as every other page.
  const theme = isSectioned(store) ? await loadThemePage(store, subdomain, "cart") : null;
  const show = (theme?.sections.find((s) => s.type === "cart_main")?.settings ?? {}) as { showFreeShippingBar?: boolean; showCoupon?: boolean };

  const content = (
    <div>
      <h1 className="mb-6 text-2xl font-semibold">Your cart</h1>
      <BagNotices param={subdomain} notices={bag.notices} />
      <UndoRemove param={subdomain} />
      {bag.lines.length > 0 && <TrackOnOpen event={{ type: "cart_viewed", valueInPaise: net, items: bag.lines.map((l) => ({ id: l.variantId ?? l.productId, name: l.name, variant: l.label, priceInPaise: l.unitPriceInPaise, quantity: l.quantity })) }} />}
      {bag.unavailable.length > 0 && (
        <section aria-labelledby="unavailable" className="mb-8 border border-current/20 p-4">
          <h2 id="unavailable" className="text-sm font-semibold">Not available, not in the total</h2>
          {bag.unavailable.map((item) => (
            <div key={item.key} className="flex items-center justify-between gap-4 text-sm">
              <p><span className="font-medium">{item.name}.</span> {item.message}</p>
              <RemoveUnavailable param={subdomain} item={item} />
            </div>
          ))}
        </section>
      )}
      {bag.lines.length === 0 ? (
        <div className="space-y-4">
          <p className="text-sm">{bag.unavailable.length > 0 ? "Nothing in your cart can be bought right now." : "Your cart is empty."}</p>
          <Link href={to("/")} className="inline-flex min-h-11 items-center text-sm font-medium underline underline-offset-4">Continue shopping</Link>
        </div>
      ) : (
        <div className="grid gap-10 lg:grid-cols-[1fr_22rem]">
          <ul className="divide-y divide-current/15 border-y border-current/15">
            {bag.lines.map((line) => (
              <li key={line.key} className="grid grid-cols-[5rem_1fr_auto] gap-x-4 py-5">
                <ProductImage src={line.imageUrl ?? undefined} alt={line.imageAlt} className="aspect-[3/4] w-20 object-cover" />
                <div className="min-w-0">
                  <Link href={to(`/products/${line.slug}${line.variantId ? `?variant=${line.variantId}` : ""}`)} className="text-sm font-medium underline-offset-4 hover:underline">{line.name}</Link>
                  {line.label && <p className="text-sm opacity-80">{line.label}</p>}
                  {line.note && <p className="text-sm italic opacity-80">“{line.note}”</p>}
                  {line.servingTimes && <p className="text-sm">{servedText(line.servingTimes)}</p>}
                  <p className="mb-2 text-sm">
                    {formatPaise(line.unitPriceInPaise)}
                    {line.mrpInPaise && <> <s className="opacity-75"><span className="sr-only">MRP </span>{formatPaise(line.mrpInPaise)}</s></>}
                  </p>
                  <BagLineControls param={subdomain} item={line} quantity={line.quantity} max={line.max} />
                </div>
                <p className="text-right text-sm font-semibold tabular-nums">{formatPaise(line.unitPriceInPaise * line.quantity)}</p>
              </li>
            ))}
          </ul>
          <section aria-label="Summary" className="h-fit space-y-5 border border-current/20 p-5">
            {show.showFreeShippingBar !== false && store.freeShippingThresholdInPaise > 0 && (missing !== null ? (
              <div className="text-sm">
                <p>Add {formatPaise(missing)} more for free shipping.</p>
                <div aria-hidden className="mt-2 h-1.5 bg-current/15"><div className="h-full bg-(--store-primary)" style={{ width: `${Math.min(100, Math.round((net / (net + missing)) * 100))}%` }} /></div>
              </div>
            ) : quote.totals.shippingInPaise === 0 && <p className="text-sm">You have free shipping.</p>)}
            {(show.showCoupon !== false || code) && <CouponForm param={subdomain} code={code} error={quote.couponError} note={quote.couponNote} discount={quote.discount} />}
            <OrderTotals amounts={quote.totals} discountName={quote.discount?.name} taxInPaise={quote.tax?.totalInPaise} totalLabel="Estimated total" />
            {quote.savedOnMrpInPaise > 0 && <p className="text-sm">You save {formatPaise(quote.savedOnMrpInPaise)} on MRP.</p>}
            {quote.blocked ? <p role="alert" className="text-sm">{quote.blocked}</p> : <Link href={to("/checkout")} className={`${accountButton} w-full`}>Checkout</Link>}
          </section>
        </div>
      )}
    </div>
  );
  if (!theme) return content;
  return (
    <div data-full-width>
      <Sections sections={theme.sections} globals={theme.globals} preview={theme.preview} promises={theme.promises} main={{ cart_main: <Container className="py-8 md:py-12">{content}</Container> }} />
    </div>
  );
}
