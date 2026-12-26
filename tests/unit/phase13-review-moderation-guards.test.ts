import { describe, expect, it } from "vitest";
import {
  canSubmitVerifiedReview,
  isReviewVisibleOnStorefront,
} from "@/lib/reviews/moderation-guards";

describe("Phase 13: Verified-buyer review moderation guards (AC-REV-01)", () => {
  it("allows only verified buyers with valid integer ratings 1-5", () => {
    expect(canSubmitVerifiedReview({ hasDeliveredOrderForProduct: false, rating: 5 }).allowed).toBe(false);
    expect(canSubmitVerifiedReview({ hasDeliveredOrderForProduct: true, rating: 0 }).allowed).toBe(false);
    expect(canSubmitVerifiedReview({ hasDeliveredOrderForProduct: true, rating: 4.5 }).allowed).toBe(false);
    expect(canSubmitVerifiedReview({ hasDeliveredOrderForProduct: true, rating: 5 }).allowed).toBe(true);
  });

  it("hides reviews publicly until explicitly approved", () => {
    expect(isReviewVisibleOnStorefront({ isApproved: false })).toBe(false);
    expect(isReviewVisibleOnStorefront({ isApproved: true, isHidden: true })).toBe(false);
    expect(isReviewVisibleOnStorefront({ isApproved: true, isHidden: false })).toBe(true);
  });
});
