import type { TrackingView } from "@/lib/orders/tracking";

const time = (iso: string) => new Date(iso).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" });

/** Parcels and steps of an order; the same on the order page and on "Track order" (SF-TRK-03, 06). */
export function OrderProgress({ view, shipped }: { view: TrackingView; /** The order is sent or closed, so no parcel is awaited. */ shipped?: boolean }) {
  return (
    <div className="space-y-8 text-left text-sm">
      {view.path && (
        <section aria-label="Order progress">
          <ol className="grid gap-0 sm:auto-cols-fr sm:grid-flow-col">
            {view.path.map((step, i) => (
              <li key={step.name} aria-current={step.state === "now" ? "step" : undefined} className="relative flex gap-3 pb-5 sm:block sm:pr-3 sm:pb-0">
                {i < view.path!.length - 1 && <span aria-hidden className={`absolute top-7 left-3.5 h-[calc(100%-1.75rem)] w-px sm:top-3.5 sm:left-7 sm:h-px sm:w-[calc(100%-1.75rem)] ${view.path![i + 1].state === "later" ? "bg-current opacity-20" : "bg-current"}`} />}
                <span aria-hidden className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-current text-xs ${step.state === "later" ? "opacity-70" : step.state === "now" ? "border-2 font-bold" : ""}`}>{step.state === "done" ? "✓" : i + 1}</span>
                <span className="block sm:mt-2">
                  <span className={step.state === "now" ? "font-semibold" : undefined}>{step.name}</span>
                  {step.state === "done" && <span className="sr-only"> (done)</span>}{step.state === "later" && <span className="sr-only"> (not yet)</span>}
                  {step.at && <span className="block text-xs opacity-75">{time(step.at)}</span>}
                </span>
              </li>
            ))}
          </ol>
        </section>
      )}
      <div className="grid gap-8 sm:grid-cols-2">
      <section>
        <h2 className="mb-2 font-semibold">{view.parcels.length > 1 ? "Parcels" : "Parcel"}</h2>
        {view.parcels.length === 0 && <p>{shipped ? "There is no parcel." : "We'll show tracking details here once your order ships."}</p>}
        <ul className="space-y-5">
          {view.parcels.map((p) => (
            <li key={p.id}>
              <p>{p.courierName}{p.trackingNumber && `, tracking number ${p.trackingNumber}`}</p>
              {view.parcels.length > 1 && <p>{p.items}</p>}
              {p.trackingUrl && <p><a href={p.trackingUrl} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center underline underline-offset-4">Follow the parcel</a></p>}
              <ol className="mt-2 space-y-1">{p.events.map((e, i) => <li key={i}>{e.message}{e.location && ` ${e.location}.`}<span className="block">{time(e.at)}</span></li>)}</ol>
            </li>
          ))}
        </ul>
      </section>
      <section>
        <h2 className="mb-2 font-semibold">History</h2>
        <ol className="space-y-2">{view.steps.map((e, i) => <li key={i}>{e.message}<span className="block">{time(e.at)}</span></li>)}</ol>
      </section>
      </div>
    </div>
  );
}
