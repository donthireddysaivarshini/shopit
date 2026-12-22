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

export function FashionProductDetail({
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
      <div className={`grid gap-16 sm:grid-cols-[3fr_2fr] ${fadeUpIn}`}>
        <ProductGallery images={product.images} alt={product.name} className="aspect-[4/5] w-full" />
        <div className="font-sans">
          <div className="flex items-start justify-between gap-4">
            <h1 className="font-serif text-3xl font-light">{product.name}</h1>
            <WishlistButton
              storeId={store.id}
              subdomainParam={subdomainParam}
              productId={product.id}
              isWishlisted={isWishlisted}
            />
          </div>
          {count > 0 && (
            <p className="mt-2 flex items-center gap-1.5 text-xs opacity-70">
              <RatingStars rating={avg} /> {avg.toFixed(1)} ({count})
            </p>
          )}
          {hasVariants ? (
            <div className="mt-4">
              <VariantSelector
                storeId={store.id}
                subdomainParam={subdomainParam}
                productId={product.id}
                basePriceInPaise={product.priceInPaise}
                variants={product.variants}
              />
            </div>
          ) : (
            <>
              <p className="mt-3 text-lg" style={{ color: "var(--store-primary)" }}>
                {formatPaise(product.priceInPaise)}
              </p>
              <div className="mt-8">
                <AddToCartForm
                  storeId={store.id}
                  subdomainParam={subdomainParam}
                  productId={product.id}
                  maxQuantity={product.inventory}
                />
              </div>
            </>
          )}
          <p className="mt-8 text-sm leading-relaxed text-neutral-600">{renderRichText(product.description)}</p>
          <ProductSpecs definitions={productFieldDefinitions} values={product.customFields} />
        </div>
      </div>

      <section className="mt-20 max-w-lg font-sans">
        <h2 className="mb-4 font-serif text-xl font-light">Reviews</h2>
        <ReviewList reviews={product.reviews} />
        <ReviewForm productId={product.id} subdomainParam={subdomainParam} productSlug={product.slug} />
      </section>

      <RelatedProducts store={store} products={relatedProducts} subdomainParam={subdomainParam} heading="Complete the look" />
    </div>
  );
}
