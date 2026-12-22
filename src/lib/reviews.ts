export function computeRatingStats(reviews: { rating: number }[]): { avg: number; count: number } {
  if (reviews.length === 0) return { avg: 0, count: 0 };
  const sum = reviews.reduce((total, review) => total + review.rating, 0);
  return { avg: sum / reviews.length, count: reviews.length };
}
