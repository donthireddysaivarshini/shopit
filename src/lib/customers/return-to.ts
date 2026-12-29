/** Where a shopper goes after signing in: a page of this store, never another website. */
const ALLOWED = /^\/(?:account|checkout|cart|wishlist|products|collections|category|order|track|pages)?(?:[/?#][^\s\\]*)?$/;

export function safeReturnTo(raw: string | null | undefined, fallback = "/account"): string {
  const path = raw?.trim() ?? "";
  if (!path.startsWith("/") || path.startsWith("//") || /^\/account\/(login|register|verify|forgot-password|reset-password)/.test(path)) return fallback;
  return ALLOWED.test(path) && !path.includes("//") ? path : fallback;
}
