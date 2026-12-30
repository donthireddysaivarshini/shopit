import type { TrackingView } from "@/lib/orders/tracking";

const time = (iso: string) => new Date(iso).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" });

/** Parcels and steps of an order; the same on the order page and on "Track order" (SF-TRK-03, 06). */
export function OrderProgress({ view, shipped }: { view: TrackingView; /** The order is sent or closed, so no parcel is awaited. */ shipped?: boolean }) {
  return (
    <div className="grid gap-8 text-left text-sm sm:grid-cols-2">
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
        <h2 className="mb-2 font-semibold">Progress</h2>
        <ol className="space-y-2">{view.steps.map((e, i) => <li key={i}>{e.message}<span className="block">{time(e.at)}</span></li>)}</ol>
      </section>
    </div>
  );
}
