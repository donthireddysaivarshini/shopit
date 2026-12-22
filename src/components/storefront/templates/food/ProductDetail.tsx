import { ProductGallery } from "@/components/storefront/product-gallery";
import { AddToCartForm } from "@/components/storefront/add-to-cart-form";
import { VariantSelector } from "@/components/storefront/variant-selector";
import { ProductSpecs } from "@/components/storefront/product-specs";
import { RelatedProducts } from "@/components/storefront/related-products";
import { WishlistButton } from "@/components/storefront/wishlist-button";
import { RatingStars } from "@/components/storefront/rating-stars";
import { ReviewList } from "@/components/storefront/review-list";
import { ReviewForm } from "@/components/storefront/review-form";
import { formatPaise } from "@/lib/money";
import { renderRichText } from "@/lib/rich-text";
import { computeRatingStats } from "@/lib/reviews";
import type { TemplateProductDetailProps } from "@/lib/storefront-types";
import { fadeUpIn } from "@/lib/design-tokens";

export function FoodProductDetail({
  store,
  subdomainParam,
  product,
  productFieldDefinitions,
  relatedProducts,
  isWishlisted,
}: TemplateProductDetailProps) {
  const hasVariants = product.variants.length > 0;
  const { avg, count } = computeRatingStats(product.reviews);

  return (
    <div>
      <div className={`grid gap-8 rounded-3xl border border-amber-200 bg-white p-6 shadow-lift sm:grid-cols-2 ${fadeUpIn}`}>
        <ProductGallery images={product.images} alt={product.name} className="aspect-square w-full rounded-2xl" />
        <div>
          <div className="flex items-start justify-between gap-4">
            <h1 className="text-3xl font-black">{product.name}</h1>
            <WishlistButton
              storeId={store.id}
              subdomainParam={subdomainParam}
              productId={product.id}
              isWishlisted={isWishlisted}
            />
          </div>
          {count > 0 && (
            <p className="mt-1 flex items-center gap-1.5 text-sm opacity-70">
              <RatingStars rating={avg} /> {avg.toFixed(1)} ({count})
            </p>
          )}
          <p className="mt-4 text-sm leading-relaxed text-neutral-600">{renderRichText(product.description)}</p>
          <ProductSpecs definitions={productFieldDefinitions} values={product.customFields} />

          {hasVariants ? (
            <div className="mt-6">
              <VariantSelector
                storeId={store.id}
                subdomainParam={subdomainParam}
                productId={product.id}
                basePriceInPaise={product.priceInPaise}
                variants={product.variants}
              />
            </div>
          ) : (
            <div className="mt-6 flex items-center gap-4">
              <span
                className="rounded-full px-4 py-1.5 text-lg font-black text-white"
                style={{ background: "var(--store-primary)" }}
              >
                {formatPaise(product.priceInPaise)}
              </span>
              <AddToCartForm
                storeId={store.id}
                subdomainParam={subdomainParam}
                productId={product.id}
                maxQuantity={product.inventory}
              />
            </div>
          )}
        </div>
      </div>

      <section className="mt-16 max-w-lg">
        <h2 className="mb-4 text-lg font-extrabold text-orange-600">Reviews</h2>
        <ReviewList reviews={product.reviews} />
        <ReviewForm productId={product.id} subdomainParam={subdomainParam} productSlug={product.slug} />
      </section>

      <RelatedProducts store={store} products={relatedProducts} subdomainParam={subdomainParam} heading="Pairs well with" />
    </div>
  );
}
