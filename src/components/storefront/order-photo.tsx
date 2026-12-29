import { thumbnailUrl } from "@/lib/image-sizes";

/** The photo as it was when the order was placed. Orders from before Phase 8 have none. */
export function OrderPhoto({ url }: { url: string | null | undefined }) {
  // eslint-disable-next-line @next/next/no-img-element -- a stored small size on any configured CDN host
  return url ? <img src={thumbnailUrl(url)} alt="" loading="lazy" className="h-20 w-15 shrink-0 object-cover" /> : <span aria-hidden className="h-20 w-15 shrink-0 bg-current/10" />;
}
