import Link from "next/link";
import { storefrontPath } from "@/lib/storefront-url";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { getStoreByParam } from "@/lib/store-resolution";
import { PRIVATE_PAGE } from "@/lib/storefront-seo";
import { getCart } from "@/lib/cart";
import { formatPaise } from "@/lib/money";
import { resolveSellableLine, SELLABLE_MESSAGES } from "@/lib/catalog/sellable";
import { RemoveCartLineButton } from "@/components/storefront/remove-cart-line-button";
import { ProductImage } from "@/components/storefront/product-image";
import { CartQuantityForm } from "@/components/storefront/cart-quantity-form";
import { CartSummaryPanel } from "@/components/storefront/cart-coupon-preview";

export const metadata = { ...PRIVATE_PAGE, title: "Your cart" };

export default async function CartPage({ params }: { params: Promise<{ subdomain: string }> }) {
  const { subdomain } = await params;
  const store = await getStoreByParam(subdomain);
  if (!store) notFound();

  const cartItems = await getCart(store.id);
  const products = await prisma.product.findMany({
    where: { id: { in: cartItems.map((item) => item.productId) }, storeId: store.id },
    include: { variants: true },
  });

  const checked = cartItems.map((item) => {
    const product = products.find((p) => p.id === item.productId);
    return { item, product, line: resolveSellableLine(product, item.variantId) };
  });
  const lines = checked.flatMap(({ item, product, line }) =>
    product && line.ok
      ? [{ product, variant: line.variant, unitPrice: line.unitPriceInPaise, quantity: item.quantity }]
      : []
  );
  // Kept visible so the shopper knows why the total changed and can remove them (SF-CART-13).
  const unavailable = checked.flatMap(({ item, product, line }) =>
    line.ok ? [] : [{ item, name: product?.name ?? "An item", message: SELLABLE_MESSAGES[line.issue] }]
  );

  const subtotal = lines.reduce((sum, line) => sum + line.unitPrice * line.quantity, 0);

  return (
    <div>
      <h1 className="mb-6 text-2xl font-semibold">Your cart</h1>
      {unavailable.length > 0 && (
        <section aria-label="Not available" className="mb-6 space-y-3 rounded-xl border border-current/15 p-4">
          <h2 className="text-sm font-semibold">Not available — not included in the total</h2>
          {unavailable.map(({ item, name, message }) => (
            <div key={`${item.productId}:${item.variantId ?? "base"}`} className="flex items-center justify-between gap-4 text-sm">
              <p>
                <span className="font-medium">{name}</span> <span className="opacity-70">— {message}</span>
              </p>
              <RemoveCartLineButton
                subdomainParam={subdomain}
                productId={item.productId}
                variantId={item.variantId}
                label={name}
              />
            </div>
          ))}
        </section>
      )}
      {lines.length === 0 ? (
        <div className="space-y-4">
          <p className="text-sm opacity-70">
            {unavailable.length > 0 ? "Nothing in your cart can be bought right now." : "Your cart is empty."}
          </p>
          <Link href={storefrontPath(subdomain)} className="text-sm font-medium underline">
            Continue shopping
          </Link>
        </div>
      ) : (
        <div className="space-y-6">
          <div className="divide-y divide-neutral-200/20">
            {lines.map(({ product, variant, unitPrice, quantity }) => {
              return (
                <div key={`${product.id}:${variant?.id ?? "base"}`} className="flex items-center gap-4 py-4">
                  <ProductImage src={product.images[0]} alt={product.name} className="h-16 w-16 rounded-md" />
                  <div className="flex-1">
                    <p className="text-sm font-medium">{product.name}</p>
                    {variant && (
                      <p className="text-xs opacity-60">
                        {variant.title || `${variant.optionName}: ${variant.optionValue}`}
                      </p>
                    )}
                    <p className="text-sm opacity-70">{formatPaise(unitPrice)}</p>
                  </div>
                  <CartQuantityForm
                    subdomainParam={subdomain}
                    productId={product.id}
                    variantId={variant?.id}
                    quantity={quantity}
                    maxQuantity={variant?.inventory ?? product.inventory}
                  />
                  <p className="w-24 text-right text-sm font-semibold">{formatPaise(unitPrice * quantity)}</p>
                </div>
              );
            })}
          </div>
          <CartSummaryPanel
            subdomainParam={subdomain}
            subtotalInPaise={subtotal}
            freeShippingThresholdInPaise={store.freeShippingThresholdInPaise}
            flatShippingInPaise={store.flatShippingInPaise}
          />
        </div>
      )}
    </div>
  );
}
