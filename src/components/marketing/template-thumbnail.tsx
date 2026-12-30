/**
 * The demo shop itself, made small: the picture is always the real design. Without a demo shop (for
 * example on a new installation) the drawing of the template is shown.
 */
export function TemplateThumbnail({ name, demoUrl, drawing }: { name: string; demoUrl?: string; drawing: string }) {
  return (
    <div className="relative aspect-[4/3] w-full overflow-hidden rounded-lg border border-neutral-200 bg-neutral-50">
      {demoUrl ? (
        <iframe
          src={demoUrl}
          title={`${name} template`}
          loading="lazy"
          tabIndex={-1}
          aria-hidden
          // Four times as wide and shown at a quarter: the layout for computers. Moved up by the height of the demo notice.
          className="pointer-events-none absolute -top-[9px] left-0 h-[420%] w-[400%] origin-top-left scale-25 border-0 bg-white"
        />
      ) : (
        // eslint-disable-next-line @next/next/no-img-element -- a small drawing from our own files
        <img src={drawing} alt={`${name} template, drawing`} className="h-full w-full object-cover" />
      )}
    </div>
  );
}
