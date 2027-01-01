/**
 * Rules for choosing size, colour and other options (SF-PDP-02 to 08). Pure, so the shop page and the
 * tests use the same code. A shopper can never end up with a combination that cannot be bought.
 */
import { PRODUCT_COLOUR_OPTION } from "@/lib/catalog/limits";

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

/**
 * Photos that belong to what is chosen, the closest first (ADR-045): those whose every option is chosen
 * come before those with one still open, more matching options before fewer, and on a tie a colour goes
 * first because it changes the look most. A photo of another value is never among them.
 */
export function ownPhotos<T extends { options: Selection }>(photos: T[], selection: Selection): T[] {
  return photos
    .flatMap((photo) => {
      const pairs = Object.entries(photo.options);
      const matching = pairs.filter(([name, value]) => selection[name] === value);
      if (matching.length === 0 || pairs.some(([name, value]) => selection[name] && selection[name] !== value)) return [];
      const colour = matching.some(([name]) => PRODUCT_COLOUR_OPTION.test(name));
      return [{ photo, rank: (matching.length === pairs.length ? 100 : 0) + matching.length * 10 + (colour ? 1 : 0) }];
    })
    .sort((a, b) => b.rank - a.rank)
    .map(({ photo }) => photo);
}

/** The gallery for a choice: its own photos, else the general ones, else all. Never empty when there is a photo. */
export function photosFor<T extends { options: Selection }>(photos: T[], selection: Selection): T[] {
  // A size that no photo is about says nothing about the photos.
  if (!photos.some((p) => Object.keys(p.options).some((name) => selection[name]))) return photos;
  const own = ownPhotos(photos, selection);
  if (own.length > 0) return own;
  const general = photos.filter((p) => Object.keys(p.options).length === 0);
  return general.length > 0 ? general : photos;
}
