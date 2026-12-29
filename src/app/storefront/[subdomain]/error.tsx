"use client";

/** A problem on our side must never look like an empty shop or a missing product. */
export default function StoreError({ reset }: { error: Error; reset: () => void }) {
  return (
    <div role="alert" className="mx-auto max-w-lg px-4 py-24 text-center">
      <h1 className="text-xl font-semibold">Something went wrong</h1>
      <p className="mt-3">Please try again in a moment. Your bag is safe.</p>
      <p className="mt-6 flex justify-center gap-6">
        <button type="button" onClick={reset} className="min-h-11 underline">Try again</button>
        {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- a full load starts clean after an error */}
        <a href="/" className="inline-flex min-h-11 items-center underline">Go home</a>
      </p>
    </div>
  );
}
