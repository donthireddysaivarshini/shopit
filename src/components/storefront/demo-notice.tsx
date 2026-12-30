import { getAppOrigin } from "@/lib/storefront-url";

/** Tells visitors of a demo shop where they are. */
export function DemoNotice({ templateKey }: { templateKey: string }) {
  return (
    <div role="note" aria-label="Demo shop" className="flex min-h-9 flex-wrap items-center justify-center gap-x-3 bg-black px-4 py-1.5 text-center text-xs text-white">
      <span>This is a demo shop. You can try everything; no order is placed.</span>
      <a href={`${getAppOrigin()}/signup?template=${encodeURIComponent(templateKey)}`} className="font-semibold underline underline-offset-2">Start with this design</a>
    </div>
  );
}
