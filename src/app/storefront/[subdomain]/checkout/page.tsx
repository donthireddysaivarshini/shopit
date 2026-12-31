import { randomUUID } from "node:crypto";
import { notFound, redirect } from "next/navigation";
import { CheckoutForm } from "@/components/storefront/checkout-form";
import { getCoupon } from "@/lib/cart";
import { loadBag } from "@/lib/checkout/bag";
import { quoteBag, toCheckoutQuote } from "@/lib/checkout/quote";
import { prisma } from "@/lib/db";
import { isPreviewParam } from "@/lib/preview";
import { getAuthenticatedShopper } from "@/lib/shopper-auth";
import { getStoreByParam } from "@/lib/store-resolution";
import { openState, timeSlots, whenText } from "@/lib/ordering/hours";
import { pickupAddress } from "@/lib/ordering/pickup";
import { readCheckoutSettings, readOrderingSettings } from "@/lib/store-settings";
import { PRIVATE_PAGE } from "@/lib/storefront-seo";
import { storefrontPath } from "@/lib/storefront-url";

export const metadata = { ...PRIVATE_PAGE, title: "Checkout" };

export default async function CheckoutPage({ params }: { params: Promise<{ subdomain: string }> }) {
  const { subdomain } = await params;
  const store = await getStoreByParam(subdomain);
  if (!store) notFound();
  if (isPreviewParam(subdomain)) return <p className="text-sm">Checkout is turned off in the preview. Open your live store to test an order.</p>;

  const [bag, code, shopper] = await Promise.all([loadBag(store), getCoupon(store.id), getAuthenticatedShopper(store.id)]);
  // The bag page explains what is missing or has changed.
  if (bag.lines.length === 0 || bag.unavailable.length > 0 || bag.notices.length > 0) redirect(storefrontPath(subdomain, "/cart"));

  const [quote, savedAddresses, policies] = await Promise.all([
    quoteBag(store, bag, { code, buyer: { customerId: shopper?.id ?? null, email: shopper?.emailNormalized ?? null, phone: shopper?.phone ?? null } }),
    shopper
      ? prisma.customerAddress.findMany({
          where: { storeId: store.id, customerId: shopper.id }, orderBy: [{ isDefault: "desc" }, { updatedAt: "desc" }],
          select: { id: true, label: true, recipientName: true, phone: true, addressLine: true, addressLine2: true, landmark: true, city: true, state: true, pincode: true, isDefault: true },
        })
      : [],
    prisma.policyPage.findMany({ where: { storeId: store.id, isPublished: true }, orderBy: { slug: "asc" }, select: { slug: true, title: true } }),
  ]);

  const ordering = readOrderingSettings(store.settings);
  const state = openState(ordering);
  const receiving = ordering.mode !== "FRESH" ? null : {
    delivery: ordering.delivery, pickup: await pickupAddress(store.id, ordering), open: state.open, openText: state.text, prepMinutes: ordering.prepMinutes,
    slots: timeSlots(ordering).map((at) => {
      const [day, time] = whenText(at).split(", ");
      return { value: at.toISOString(), day: day[0].toUpperCase() + day.slice(1), time };
    }),
  };

  return (
    <div>
      <h1 className="mb-6 text-2xl font-semibold">Checkout</h1>
      <CheckoutForm
        param={subdomain}
        checkoutKey={randomUUID()}
        receiving={receiving}
        items={bag.lines.map((l) => ({ key: l.key, name: l.name, label: [l.label, l.note && `"${l.note}"`].filter(Boolean).join(", ") || null, quantity: l.quantity, amountInPaise: l.unitPriceInPaise * l.quantity, imageUrl: l.imageUrl }))}
        initialQuote={toCheckoutQuote(quote)}
        code={code}
        customer={shopper ? { name: shopper.name ?? "", email: shopper.email ?? "", phone: shopper.phone ?? "" } : null}
        savedAddresses={savedAddresses}
        allowNote={readCheckoutSettings(store.settings).orderNotes}
        policies={policies.map((p) => ({ href: storefrontPath(subdomain, `/policies/${p.slug}`), title: p.title }))}
      />
    </div>
  );
}
