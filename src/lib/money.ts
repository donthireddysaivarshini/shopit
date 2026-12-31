// Making a formatter costs far more than using it, and a page has dozens of prices.
const rupeeFormat = (digits: 0 | 2) => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", minimumFractionDigits: digits, maximumFractionDigits: digits });
const WHOLE = rupeeFormat(0);
const WITH_PAISE = rupeeFormat(2);

/** Paise are shown whenever there are any, so the page never shows another amount than is charged. */
export function formatPaise(paise: number): string {
  return (paise % 100 === 0 ? WHOLE : WITH_PAISE).format(paise / 100);
}

export function rupeesToPaise(rupees: number): number {
  return Math.round(rupees * 100);
}

/** Rounded down, so a saving is never overstated. Whole numbers first: (1 - 0.9) * 100 is 9.99. */
export const percentOff = (mrpInPaise: number | null | undefined, priceInPaise: number): number =>
  mrpInPaise && mrpInPaise > priceInPaise ? Math.floor(((mrpInPaise - priceInPaise) * 100) / mrpInPaise) : 0;
