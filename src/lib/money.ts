/** Paise are shown whenever there are any, so the page never shows another amount than is charged. */
export function formatPaise(paise: number): string {
  const digits = paise % 100 === 0 ? 0 : 2;
  return new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", minimumFractionDigits: digits, maximumFractionDigits: digits }).format(paise / 100);
}

export function rupeesToPaise(rupees: number): number {
  return Math.round(rupees * 100);
}

/** Rounded down, so a saving is never overstated. Whole numbers first: (1 - 0.9) * 100 is 9.99. */
export const percentOff = (mrpInPaise: number | null | undefined, priceInPaise: number): number =>
  mrpInPaise && mrpInPaise > priceInPaise ? Math.floor(((mrpInPaise - priceInPaise) * 100) / mrpInPaise) : 0;
