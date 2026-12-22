import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { getStoreByParam } from "@/lib/store-resolution";
import { getCart } from "@/lib/cart";
import { formatPaise } from "@/lib/money";
import { ProductImage } from "@/components/storefront/product-image";
import { CartQuantityForm } from "@/components/storefront/cart-quantity-form";
import { Button } from "@/components/ui/button";

export default async function CartPage({ params }: { params: Promise<{ subdomain: string }> }) {
  const { subdomain } = await params;
  const store = await getStoreByParam(subdomain);
  if (!store) notFound();

  const cartItems = await getCart(store.id);
  const products = await prisma.product.findMany({
    where: { id: { in: cartItems.map((item) => item.productId) }, storeId: store.id, isActive: true, deletedAt: null },
    include: { variants: true },
  });

  const lines = cartItems
    .map((item) => {
      const product = products.find((p) => p.id === item.productId);
      if (!product) return null;
      const variant = item.variantId ? product.variants.find((v) => v.id === item.variantId) : undefined;
      if (item.variantId && !variant) return null;
      return { product, variant, quantity: item.quantity };
    })
    .filter(
      (line): line is { product: (typeof products)[number]; variant: (typeof products)[number]["variants"][number] | undefined; quantity: number } =>
        line !== null
    );

  const subtotal = lines.reduce((sum, line) => {
    const unit =
      line.variant?.priceInPaise ?? line.product.priceInPaise + (line.variant?.priceAdjustmentInPaise ?? 0);
    return sum + unit * line.quantity;
  }, 0);

  return (
    <div>
      <h1 className="mb-6 text-2xl font-semibold">Your cart</h1>
      {lines.length === 0 ? (
        <div className="space-y-4">
          <p className="text-sm opacity-70">Your cart is empty.</p>
          <Link href={`/storefront/${subdomain}`} className="text-sm font-medium underline">
            Continue shopping
          </Link>
        </div>
      ) : (
        <div className="space-y-6">
          <div className="divide-y divide-neutral-200/20">
            {lines.map(({ product, variant, quantity }) => {
              const unitPrice =
                variant?.priceInPaise ?? product.priceInPaise + (variant?.priceAdjustmentInPaise ?? 0);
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
                    storeId={store.id}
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
          <div className="flex items-center justify-between border-t border-neutral-200/20 pt-4">
            <p className="text-lg font-semibold">Subtotal: {formatPaise(subtotal)}</p>
            <Link href={`/storefront/${subdomain}/checkout`}>
              <Button>Checkout</Button>
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}
