export function ProductImage({ src, alt, className }: { src: string | undefined; alt: string; className?: string }) {
  if (src) {
    // eslint-disable-next-line @next/next/no-img-element -- remote/user-provided product images, arbitrary hosts
    return <img src={src} alt={alt} className={className} />;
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
