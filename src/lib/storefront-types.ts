import type { Store, Product, Template, CustomFieldDefinition, ProductVariant, Category, Review } from "@/generated/prisma/client";

export type StoreWithTemplate = Store & { template: Template };

export type TemplateLayoutProps = {
  store: StoreWithTemplate;
  subdomainParam: string;
  children: React.ReactNode;
};

export type TemplateHomeProps = {
  store: StoreWithTemplate;
  subdomainParam: string;
  products: Product[];
  categories: Category[];
  customFieldDefs: CustomFieldDefinition[];
  searchParams: Record<string, string | undefined>;
  ratings?: Record<string, { avg: number; count: number }>;
  /** Service promises that the store's settings really support. */
  promises?: string[];
};

export type TemplateProductDetailProps = {
  store: StoreWithTemplate;
  subdomainParam: string;
  product: Product & { variants: ProductVariant[]; reviews: Review[] };
  productFieldDefinitions: CustomFieldDefinition[];
  relatedProducts: Product[];
  isWishlisted: boolean;
};

export type ProductCardProps = {
  product: Product;
  subdomainParam: string;
  avgRating?: number;
  reviewCount?: number;
};
