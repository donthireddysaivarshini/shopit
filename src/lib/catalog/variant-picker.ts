/**
 * Rules for choosing size, colour and other options (SF-PDP-02 to 08). Pure, so the shop page and the
 * tests use the same code. A shopper can never end up with a combination that cannot be bought.
 */
export type PickerVariant = {
  id: string;
  options: Record<string, string>;
  priceInPaise: number;
  mrpInPaise: number | null;
  sku: string | null;
  canBuy: boolean;
  /** Most pieces one order line can have. */
  max: number;
  /** The number of pieces, only when it is low enough to say so. */
  left: number | null;
};
export type PickerOption = { name: string; isColour: boolean; values: { value: string; hex: string | null }[] };
export type Selection = Record<string, string>;

const fits = (variant: PickerVariant, selection: Selection) => Object.entries(selection).every(([name, value]) => variant.options[name] === value);

/** "none": no variant with this value can be bought. "conflict": only with another choice elsewhere. */
export function valueState(variants: PickerVariant[], selection: Selection, option: string, value: string): "ok" | "conflict" | "none" {
  const buyable = variants.filter((v) => v.canBuy && v.options[option] === value);
  if (buyable.length === 0) return "none";
  return buyable.some((v) => fits(v, { ...selection, [option]: value })) ? "ok" : "conflict";
}

/** Keeps the other choices when they still work together with the new one, and clears only those that do not. */
export function choose(variants: PickerVariant[], options: PickerOption[], selection: Selection, option: string, value: string): Selection {
  if (valueState(variants, selection, option, value) === "none") return selection;
  let next: Selection = { [option]: value };
  for (const { name } of options) {
    if (name === option || !selection[name]) continue;
    const wider = { ...next, [name]: selection[name] };
    if (variants.some((v) => v.canBuy && fits(v, wider))) next = wider;
  }
  return next;
}

export function selectedVariant(variants: PickerVariant[], options: PickerOption[], selection: Selection): PickerVariant | null {
  if (options.some((o) => !selection[o.name])) return null;
  return variants.find((v) => fits(v, selection)) ?? null;
}

/** The variant of the link, else the only one that can be bought, else the first colour that can be bought. */
export function initialSelection(variants: PickerVariant[], options: PickerOption[], wantedId?: string | null): Selection {
  const buyable = variants.filter((v) => v.canBuy);
  const wanted = buyable.find((v) => v.id === wantedId) ?? (buyable.length === 1 ? buyable[0] : null);
  if (wanted) return { ...wanted.options };
  const colour = options.find((o) => o.isColour);
  const first = colour?.values.find(({ value }) => buyable.some((v) => v.options[colour.name] === value));
  return colour && first ? { [colour.name]: first.value } : {};
}

export const missingOption = (options: PickerOption[], selection: Selection): string | null => options.find((o) => !selection[o.name])?.name ?? null;

/** Photos of the chosen colour; all photos when none belongs to it. */
export function photosFor<T extends { option: { name: string; value: string } | null }>(photos: T[], selection: Selection): T[] {
  const own = photos.filter((p) => p.option && selection[p.option.name] === p.option.value);
  if (own.length > 0) return own;
  const shared = photos.filter((p) => p.option === null);
  return Object.keys(selection).length > 0 && shared.length > 0 ? shared : photos;
}
