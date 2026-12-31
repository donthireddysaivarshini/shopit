"use client";

import type { PickupPlace } from "@/lib/ordering/pickup";

export type ReceivingOptions = {
  delivery: boolean;
  pickup: PickupPlace | null;
  /** "As soon as possible": possible now, or when the kitchen opens. */
  open: boolean;
  openText: string;
  prepMinutes: number;
  slots: { value: string; day: string; time: string }[];
};
export type ReceivingChoice = { fulfilment: "DELIVERY" | "PICKUP"; scheduledFor: string };

export const firstChoice = (o: ReceivingOptions | null): ReceivingChoice => ({
  fulfilment: o && !o.delivery && o.pickup ? "PICKUP" : "DELIVERY",
  scheduledFor: o && !o.open ? (o.slots[0]?.value ?? "") : "",
});

/** Delivery or pickup, now or later. Only for shops that cook to order. */
export function ReceivingFields({ options: o, value, onChange }: { options: ReceivingOptions; value: ReceivingChoice; onChange: (next: ReceivingChoice) => void }) {
  const days = [...new Set(o.slots.map((s) => s.day))];
  const ways = [...(o.delivery ? [["DELIVERY", "Delivery"] as const] : []), ...(o.pickup ? [["PICKUP", "Pickup"] as const] : [])];
  return (
    <section className="space-y-4">
      <h2 className="text-lg font-medium">How would you like it?</h2>
      {ways.length === 0 && <p role="alert" className="text-sm">This kitchen offers neither delivery nor pickup at the moment.</p>}
      <fieldset className="grid grid-cols-2 gap-2 text-sm">
        <legend className="sr-only">Delivery or pickup</legend>
        {ways.map(([key, label]) => (
          <label key={key} className="flex min-h-12 cursor-pointer items-center gap-3 rounded-(--r-corner,0.5rem) border border-current/30 px-4 has-checked:border-current has-checked:font-medium">
            <input type="radio" name="fulfilment" value={key} checked={value.fulfilment === key} onChange={() => onChange({ ...value, fulfilment: key })} />
            {label}
          </label>
        ))}
      </fieldset>
      {value.fulfilment === "PICKUP" && o.pickup && <p className="text-sm">Collect at {o.pickup.addressLine}, {o.pickup.city} {o.pickup.pincode}.</p>}
      <div>
        <label htmlFor="scheduledFor" className="mb-1 block text-sm">When?</label>
        <select id="scheduledFor" name="scheduledFor" value={value.scheduledFor} onChange={(e) => onChange({ ...value, scheduledFor: e.target.value })} className="h-11 w-full rounded-(--r-corner,0.5rem) border border-current/40 bg-transparent px-3 text-sm">
          <option value="" disabled={!o.open}>{o.open ? `As soon as possible (about ${o.prepMinutes} minutes)` : `Not now: ${o.openText.toLowerCase()}`}</option>
          {days.map((day) => (
            <optgroup key={day} label={day}>
              {o.slots.filter((s) => s.day === day).map((s) => <option key={s.value} value={s.value}>{day}, {s.time}</option>)}
            </optgroup>
          ))}
        </select>
      </div>
    </section>
  );
}
