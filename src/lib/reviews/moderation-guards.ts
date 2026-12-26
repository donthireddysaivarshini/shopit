/**
 * Enforces AC-REV-01: only a verified buyer with a delivered order for the product
 * may submit a review, and ratings must be integers from 1 to 5.
 */
export function canSubmitVerifiedReview(input: {
  hasDeliveredOrderForProduct: boolean;
  rating: number;
}): { allowed: boolean; reason?: string } {
  if (!input.hasDeliveredOrderForProduct) {
    return { allowed: false, reason: "Only verified buyers can review this product." };
  }
  if (!Number.isInteger(input.rating) || input.rating < 1 || input.rating > 5) {
    return { allowed: false, reason: "Rating must be a whole number between 1 and 5." };
  }
  return { allowed: true };
}

/**
 * Enforces AC-REV-01: unapproved or hidden reviews never appear on the storefront.
 */
export function isReviewVisibleOnStorefront(input: {
  isApproved: boolean;
  isHidden?: boolean;
}): boolean {
  return Boolean(input.isApproved) && !input.isHidden;
}
