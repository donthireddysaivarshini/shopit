import { MinimalLayout } from "@/components/storefront/templates/minimal/Layout";
import { MinimalHome } from "@/components/storefront/templates/minimal/Home";
import { MinimalProductDetail } from "@/components/storefront/templates/minimal/ProductDetail";
import { ClassicLayout } from "@/components/storefront/templates/classic/Layout";
import { ClassicHome } from "@/components/storefront/templates/classic/Home";
import { ClassicProductDetail } from "@/components/storefront/templates/classic/ProductDetail";
import { BoldLayout } from "@/components/storefront/templates/bold/Layout";
import { BoldHome } from "@/components/storefront/templates/bold/Home";
import { BoldProductDetail } from "@/components/storefront/templates/bold/ProductDetail";
import { FoodLayout } from "@/components/storefront/templates/food/Layout";
import { FoodHome } from "@/components/storefront/templates/food/Home";
import { FoodProductDetail } from "@/components/storefront/templates/food/ProductDetail";
import { ElectronicsLayout } from "@/components/storefront/templates/electronics/Layout";
import { ElectronicsHome } from "@/components/storefront/templates/electronics/Home";
import { ElectronicsProductDetail } from "@/components/storefront/templates/electronics/ProductDetail";
import type { TemplateHomeProps, TemplateLayoutProps, TemplateProductDetailProps } from "@/lib/storefront-types";

export type TemplateComponentSet = {
  Layout: (props: TemplateLayoutProps) => React.ReactElement;
  Home: (props: TemplateHomeProps) => React.ReactElement;
  ProductDetail: (props: TemplateProductDetailProps) => React.ReactElement;
};

/** The templates with fixed components. Templates made of sections are in src/templates (ADR-008). */
export const TEMPLATE_REGISTRY: Record<string, TemplateComponentSet> = {
  minimal: { Layout: MinimalLayout, Home: MinimalHome, ProductDetail: MinimalProductDetail },
  classic: { Layout: ClassicLayout, Home: ClassicHome, ProductDetail: ClassicProductDetail },
  bold: { Layout: BoldLayout, Home: BoldHome, ProductDetail: BoldProductDetail },
  food: { Layout: FoodLayout, Home: FoodHome, ProductDetail: FoodProductDetail },
  electronics: { Layout: ElectronicsLayout, Home: ElectronicsHome, ProductDetail: ElectronicsProductDetail },
};

export function getTemplateComponents(key: string): TemplateComponentSet {
  return TEMPLATE_REGISTRY[key] ?? TEMPLATE_REGISTRY.minimal;
}
