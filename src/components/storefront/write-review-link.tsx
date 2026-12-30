import Link from "next/link";
import { storefrontPath } from "@/lib/storefront-url";
import { accountLink } from "./account-styles";

/** Leads to the sign-in page first if needed, then to the form. */
export function WriteReviewLink({ param, slug, orderItemId }: { param: string; slug: string; orderItemId?: string }) {
  return <Link href={storefrontPath(param, `/account/reviews/${slug}${orderItemId ? `?item=${orderItemId}` : ""}`)} rel="nofollow" prefetch={false} className={accountLink}>Write a review</Link>;
}
