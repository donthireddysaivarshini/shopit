/** The shape of a product list while it loads, so nothing jumps when it arrives. */
export function ListingSkeleton() {
  return (
    <div role="status" aria-label="Loading products" className="mx-auto w-full max-w-(--container) px-4 py-10 md:px-6">
      <div className="mb-8 h-8 w-56 animate-pulse bg-(--c-surface) motion-reduce:animate-none" />
      <div className="grid grid-cols-2 gap-x-(--gap-grid) gap-y-10 md:grid-cols-3 lg:grid-cols-4">
        {Array.from({ length: 8 }, (_, i) => (
          <div key={i}>
            <div className="aspect-3/4 animate-pulse bg-(--c-surface) motion-reduce:animate-none" />
            <div className="mt-3 h-3 w-3/4 bg-(--c-surface)" />
            <div className="mt-2 h-3 w-1/3 bg-(--c-surface)" />
          </div>
        ))}
      </div>
    </div>
  );
}
