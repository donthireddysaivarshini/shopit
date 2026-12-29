import { imageSrcSet } from "@/lib/image-sizes";

export function ProductImage({
  src,
  alt,
  className,
  sizes = "(min-width: 768px) 50vw, 100vw",
}: {
  src: string | undefined;
  alt: string;
  className?: string;
  /** How wide the picture is on the page, so phones download a small file. */
  sizes?: string;
}) {
  const srcSet = imageSrcSet(src);
  if (src) {
    // eslint-disable-next-line @next/next/no-img-element -- remote/user-provided product images, arbitrary hosts
    return <img src={src} srcSet={srcSet} sizes={srcSet ? sizes : undefined} alt={alt} className={className} />;
  }
  return (
    <div
      className={className}
      style={{
        background: "linear-gradient(135deg, var(--store-primary) 0%, var(--store-secondary) 100%)",
        opacity: 0.15,
      }}
      aria-hidden
    />
  );
}
