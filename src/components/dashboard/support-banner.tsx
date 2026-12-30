import { endSupportViewAction } from "@/lib/actions/support-view-actions";

/** Always visible while the Shopit team looks at a store. */
export function SupportBanner({ until }: { until: Date }) {
  return (
    <div role="status" aria-label="Support view" className="sticky top-0 z-30 flex min-h-11 flex-wrap items-center justify-center gap-x-4 gap-y-1 bg-black px-4 py-2 text-sm text-white">
      <span>Support view: you can look, and nothing can be changed. It ends at {until.toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit" })}. The owner can see this visit.</span>
      <form action={endSupportViewAction}><button type="submit" className="min-h-8 font-semibold underline">End now</button></form>
    </div>
  );
}
