import type { Review } from "@/generated/prisma/client";
import { RatingStars } from "@/components/storefront/rating-stars";

export function ReviewList({ reviews }: { reviews: Review[] }) {
  if (reviews.length === 0) {
    return <p className="text-sm opacity-60">No reviews yet — be the first to write one.</p>;
  }

  return (
    <ul className="space-y-4">
      {reviews.map((review) => (
        <li key={review.id} className="rounded-lg border border-current/10 p-4">
          <div className="flex items-center justify-between">
            <p className="text-sm font-semibold">{review.authorName}</p>
            <RatingStars rating={review.rating} />
          </div>
          <p className="mt-2 text-sm opacity-80">{review.comment}</p>
        </li>
      ))}
    </ul>
  );
}
