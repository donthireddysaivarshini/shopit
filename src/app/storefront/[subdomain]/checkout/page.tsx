import { notFound, redirect } from "next/navigation";
import { getStoreByParam } from "@/lib/store-resolution";
import { getCart } from "@/lib/cart";
import { CheckoutForm } from "@/components/storefront/checkout-form";

export default async function CheckoutPage({ params }: { params: Promise<{ subdomain: string }> }) {
  const { subdomain } = await params;
  const store = await getStoreByParam(subdomain);
  if (!store || store.status !== "ACTIVE") notFound();

  const cartItems = await getCart(store.id);
  if (cartItems.length === 0) {
    redirect(`/storefront/${subdomain}/cart`);
  }

  return (
    <div>
      <h1 className="mb-6 text-2xl font-semibold">Checkout</h1>
      <CheckoutForm storeId={store.id} subdomainParam={subdomain} />
    </div>
  );
}
