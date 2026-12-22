import { MinimalProductCard } from "@/components/storefront/product-cards/minimal";
import { ImageFocusedProductCard } from "@/components/storefront/product-cards/image-focused";
import { QuickAddProductCard } from "@/components/storefront/product-cards/quick-add";
import { DetailedProductCard } from "@/components/storefront/product-cards/detailed";
import type { ProductCardProps } from "@/lib/storefront-types";

export type ProductCardComponent = (props: ProductCardProps) => React.ReactElement;

export const CARD_STYLE_REGISTRY: Record<string, ProductCardComponent> = {
  MINIMAL: MinimalProductCard,
  IMAGE_FOCUSED: ImageFocusedProductCard,
  QUICK_ADD: QuickAddProductCard,
  DETAILED: DetailedProductCard,
};

export function getProductCardComponent(style: string): ProductCardComponent {
  return CARD_STYLE_REGISTRY[style] ?? CARD_STYLE_REGISTRY.MINIMAL;
}
