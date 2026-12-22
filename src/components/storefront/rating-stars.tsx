export function RatingStars({ rating, size = "sm" }: { rating: number; size?: "sm" | "md" }) {
  const rounded = Math.round(rating);
  const textSize = size === "md" ? "text-base" : "text-sm";

  return (
    <span className={`${textSize} tracking-tight`} style={{ color: "var(--store-primary)" }} aria-label={`${rating.toFixed(1)} out of 5 stars`}>
      {"★".repeat(rounded)}
      <span className="opacity-25">{"★".repeat(5 - rounded)}</span>
    </span>
  );
}
