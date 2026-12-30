import { z } from "zod";

/** Size and weight of a parcel (SHIPPING §4), without a database. */
export const parcelSize = z.object({
  weightGrams: z.number("Enter the weight.").int().min(10, "The weight is at least 10 g.").max(50_000, "A parcel can weigh at most 50 kg."),
  length: z.number("Enter the length.").min(0.5).max(200),
  breadth: z.number("Enter the width.").min(0.5).max(200),
  height: z.number("Enter the height.").min(0.5).max(200),
});
export type ParcelSize = z.infer<typeof parcelSize>;
export const DEFAULT_PARCEL: ParcelSize = { weightGrams: 500, length: 25, breadth: 20, height: 5 };

/** Couriers charge for the space too: cm³ / 5000 is the weight in kg. */
export const volumeGrams = (p: ParcelSize) => Math.round((p.length * p.breadth * p.height) / 5);

/** From this value on the merchant needs an e-way bill before pickup. */
export const EWAY_FROM_PAISE = 50_000_00;

type Weighed = { quantity: number; weightGrams: number | null; dimensionsCm: unknown };
/** The products' own data when it is there: weights add up, the box is as large as the largest piece and gets higher. */
export function suggestParcel(items: Weighed[]): ParcelSize {
  const sizes = items.flatMap((i) => {
    const d = z.object({ length: z.number().positive(), breadth: z.number().positive().optional(), width: z.number().positive().optional(), height: z.number().positive() }).safeParse(i.dimensionsCm);
    return d.success ? [{ length: d.data.length, breadth: d.data.breadth ?? d.data.width ?? DEFAULT_PARCEL.breadth, height: d.data.height * i.quantity }] : [];
  });
  const largest = (key: "length" | "breadth") => Math.max(...sizes.map((s) => s[key]));
  const box = sizes.length > 0 ? { length: largest("length"), breadth: largest("breadth"), height: Math.min(200, sizes.reduce((sum, s) => sum + s.height, 0)) } : { length: DEFAULT_PARCEL.length, breadth: DEFAULT_PARCEL.breadth, height: DEFAULT_PARCEL.height };
  return { ...box, weightGrams: Math.min(50_000, items.reduce((sum, i) => sum + i.quantity * (i.weightGrams ?? 0), 0) || DEFAULT_PARCEL.weightGrams) };
}
