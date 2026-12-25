import { notFound, redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { getStoreByParam } from "@/lib/store-resolution";
import { getCart } from "@/lib/cart";
import { getAuthenticatedShopper } from "@/lib/shopper-auth";
import { getStoreCheckoutPaymentOptions } from "@/lib/payments/integrations";
import { CheckoutForm, type SavedCheckoutAddress } from "@/components/storefront/checkout-form";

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
  if (!store || store.status !== "ACTIVE") notFound();

  const cartItems = await getCart(store.id);
  if (cartItems.length === 0) {
    redirect(`/storefront/${subdomain}/cart`);
  }

  const products = await prisma.product.findMany({
    where: { id: { in: cartItems.map((i) => i.productId) }, storeId: store.id, isActive: true, deletedAt: null },
    include: { variants: true },
  });

  const subtotalInPaise = cartItems.reduce((sum, item) => {
    const product = products.find((p) => p.id === item.productId);
    if (!product) return sum;
    const variant = item.variantId ? product.variants.find((v) => v.id === item.variantId) : undefined;
    const unit = variant?.priceInPaise ?? product.priceInPaise + (variant?.priceAdjustmentInPaise ?? 0);
    return sum + unit * item.quantity;
  }, 0);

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
        storeId={store.id}
        subdomainParam={subdomain}
        initialCoupon={typeof sp.coupon === "string" ? sp.coupon.trim().toUpperCase() : ""}
        initialCustomer={
          shopper
            ? {
                name: shopper.name ?? "",
                email: shopper.email ?? "",
                phone: shopper.phone,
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
