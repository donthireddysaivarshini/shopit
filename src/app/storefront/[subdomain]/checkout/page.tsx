import { notFound, redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { getStoreByParam } from "@/lib/store-resolution";
import { PRIVATE_PAGE } from "@/lib/storefront-seo";
import { getCart } from "@/lib/cart";
import { resolveSellableLine } from "@/lib/catalog/sellable";
import { isPreviewParam } from "@/lib/preview";
import { storefrontPath } from "@/lib/storefront-url";
import { getAuthenticatedShopper } from "@/lib/shopper-auth";
import { getStoreCheckoutPaymentOptions } from "@/lib/payments/integrations";
import { CheckoutForm, type SavedCheckoutAddress } from "@/components/storefront/checkout-form";

export const metadata = { ...PRIVATE_PAGE, title: "Checkout" };

export default async function CheckoutPage({
  params,
  searchParams,
}: {
  params: Promise<{ subdomain: string }>;
  searchParams: Promise<{ coupon?: string }>;
}) {
  const { subdomain } = await params;
  const sp = await searchParams;
  const store = await getStoreByParam(subdomain);
  if (!store) notFound();
  if (isPreviewParam(subdomain)) {
    return <p className="text-sm">Checkout is turned off in the preview. Open your live store to test an order.</p>;
  }

  const cartItems = await getCart(store.id);
  if (cartItems.length === 0) {
    redirect(storefrontPath(subdomain, "/cart"));
  }

  const products = await prisma.product.findMany({
    where: { id: { in: cartItems.map((i) => i.productId) }, storeId: store.id },
    include: { variants: true },
  });

  const checked = cartItems.map((item) => ({
    item,
    line: resolveSellableLine(products.find((p) => p.id === item.productId), item.variantId),
  }));
  // The bag page explains which item is the problem.
  if (checked.some(({ line }) => !line.ok)) {
    redirect(storefrontPath(subdomain, "/cart"));
  }
  const subtotalInPaise = checked.reduce(
    (sum, { item, line }) => sum + (line.ok ? line.unitPriceInPaise * item.quantity : 0),
    0
  );

  const [shopper, paymentOptions] = await Promise.all([
    getAuthenticatedShopper(store.id),
    getStoreCheckoutPaymentOptions(store.id, subtotalInPaise),
  ]);

  let savedAddresses: SavedCheckoutAddress[] = [];
  if (shopper) {
    const rows = await prisma.customerAddress.findMany({
      where: { storeId: store.id, customerId: shopper.id },
      orderBy: [{ isDefault: "desc" }, { updatedAt: "desc" }],
    });
    savedAddresses = rows.map((r) => ({
      id: r.id,
      label: r.label,
      recipientName: r.recipientName,
      phone: r.phone,
      addressLine: r.addressLine,
      city: r.city,
      pincode: r.pincode,
      isDefault: r.isDefault,
    }));
  }

  return (
    <div>
      <h1 className="mb-6 text-2xl font-semibold">Checkout</h1>
      <CheckoutForm
        subdomainParam={subdomain}
        initialCoupon={typeof sp.coupon === "string" ? sp.coupon.trim().toUpperCase() : ""}
        initialCustomer={
          shopper
            ? {
                name: shopper.name ?? "",
                email: shopper.email ?? "",
                phone: shopper.phone ?? "",
              }
            : null
        }
        savedAddresses={savedAddresses}
        paymentOptions={paymentOptions}
        subtotalInPaise={subtotalInPaise}
        freeShippingThresholdInPaise={store.freeShippingThresholdInPaise}
        flatShippingInPaise={store.flatShippingInPaise}
      />
    </div>
  );
}
