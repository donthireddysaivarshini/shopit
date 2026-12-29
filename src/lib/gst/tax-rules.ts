/**
 * GST rates as dated data (ADR-032, GST-09). A class can depend on the price of one piece, after
 * discounts and including GST, so a rate is always asked for a price and a date.
 * The numbers and the "including GST" reading are assumptions until an accountant confirms them (Q9).
 */
type Band = { upToInPaise: number | null; ratePercent: number };
type DatedRule = { from: string; bands: Band[] };
type TaxClass = { label: string; rules: DatedRule[] };

export const TAX_CLASSES: Record<string, TaxClass> = {
  APPAREL: {
    label: "Clothing: 5% up to ₹2,500 a piece, 18% above",
    rules: [
      { from: "2025-09-22", bands: [{ upToInPaise: 250_000, ratePercent: 5 }, { upToInPaise: null, ratePercent: 18 }] },
      { from: "2017-07-01", bands: [{ upToInPaise: 100_000, ratePercent: 5 }, { upToInPaise: null, ratePercent: 12 }] },
    ],
  },
};
export const GST_RATES = [0, 5, 12, 18, 28, 40];

export type TaxChoice = { taxClassKey: string | null; gstRatePercent: number | null };

/** One value for a select box: "" (store default), "APPAREL" or a rate such as "5". */
export const taxChoiceValue = (choice: TaxChoice) => choice.taxClassKey ?? (choice.gstRatePercent === null ? "" : String(choice.gstRatePercent));
export function readTaxChoice(raw: string): TaxChoice | null {
  const value = raw.trim();
  if (value === "") return { taxClassKey: null, gstRatePercent: null };
  if (Object.hasOwn(TAX_CLASSES, value.toUpperCase())) return { taxClassKey: value.toUpperCase(), gstRatePercent: null };
  return GST_RATES.includes(Number(value)) ? { taxClassKey: null, gstRatePercent: Number(value) } : null;
}
export const TAX_CHOICES = [...Object.entries(TAX_CLASSES).map(([value, { label }]) => ({ value, label })), ...GST_RATES.map((r) => ({ value: String(r), label: `${r}%` }))];

/** The choice of the product, or else the default of the store. */
export const effectiveTaxChoice = (product: TaxChoice, store: TaxChoice): TaxChoice => (product.taxClassKey || product.gstRatePercent !== null ? product : store);

/** Null when nobody chose a rate: it is never guessed (PO-TAX-04). */
export function gstRateFor(choice: TaxChoice, pieceInPaise: number, at: Date): number | null {
  const taxClass = choice.taxClassKey ? TAX_CLASSES[choice.taxClassKey] : undefined;
  if (!taxClass) return choice.gstRatePercent;
  // Rules start at midnight in India.
  const rule = taxClass.rules.find((r) => at >= new Date(`${r.from}T00:00:00+05:30`));
  return rule?.bands.find((b) => b.upToInPaise === null || pieceInPaise <= b.upToInPaise)?.ratePercent ?? null;
}
