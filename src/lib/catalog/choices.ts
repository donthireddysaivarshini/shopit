/**
 * Choices of a product that have a price but no stock of their own, such as crust, toppings or milk.
 * Product page, bag, checkout and order use the same check. Safe for browser code.
 */
export type ChoiceOption = { id: string; name: string; priceInPaise: number; isDefault: boolean; isAvailable: boolean };
export type ChoiceGroup = { id: string; name: string; min: number; max: number; options: ChoiceOption[] };
/** What an order keeps of a choice. */
export type ChosenOption = { group: string; name: string; priceInPaise: number };

export const MAX_NOTE = 140;
export const MAX_CHOICES = 40;

type GroupRow = { id: string; name: string; minChoices: number; maxChoices: number; options: ChoiceOption[] };
/** Groups without options say nothing, and more can never be asked than there is. */
export const toChoiceGroups = (rows: { group: GroupRow }[]): ChoiceGroup[] =>
  rows.flatMap(({ group: g }) =>
    g.options.length === 0 ? [] : [{ id: g.id, name: g.name, min: g.minChoices, max: g.maxChoices, options: g.options.map(({ id, name, priceInPaise, isDefault, isAvailable }) => ({ id, name, priceInPaise, isDefault, isAvailable })) }]
  );

/** Prisma `include` for the groups of a product, in the order the merchant gave them. */
export const CHOICE_GROUPS = { orderBy: { sortOrder: "asc" }, include: { group: { include: { options: { orderBy: { sortOrder: "asc" } } } } } } as const;

/** "Required, choose 1", "Choose up to 5" */
export function choiceRule({ min, max }: Pick<ChoiceGroup, "min" | "max">): string {
  if (min === 0) return max === 1 ? "Optional" : `Optional, up to ${max}`;
  return min === max ? `Required, choose ${min}` : `Required, ${min} to ${max}`;
}

export const defaultChoices = (groups: ChoiceGroup[]): string[] =>
  groups.flatMap((g) => g.options.filter((o) => o.isDefault && o.isAvailable).slice(0, g.max).map((o) => o.id));

/** One more click on an option. In a group for one the new choice replaces the old one. */
export function toggleChoice(group: ChoiceGroup, chosen: string[], optionId: string): string[] {
  const own = group.options.map((o) => o.id);
  if (chosen.includes(optionId)) return group.min === 1 && group.max === 1 ? chosen : chosen.filter((id) => id !== optionId);
  if (group.max === 1) return [...chosen.filter((id) => !own.includes(id)), optionId];
  return chosen.filter((id) => own.includes(id)).length >= group.max ? chosen : [...chosen, optionId];
}

export type ChoiceResult =
  | { ok: true; optionIds: string[]; chosen: ChosenOption[]; addInPaise: number }
  /** `groupId`: where the shopper has to look. */
  | { ok: false; message: string; groupId: string | null };

export function checkChoices(groups: ChoiceGroup[], optionIds: readonly string[]): ChoiceResult {
  const wanted = [...new Set(optionIds)];
  const known = new Set(groups.flatMap((g) => g.options.map((o) => o.id)));
  if (wanted.some((id) => !known.has(id))) return { ok: false, message: "One of your choices is no longer offered. Please choose again.", groupId: null };
  const chosen: ChosenOption[] = [];
  const ids: string[] = [];
  for (const group of groups) {
    const picked = group.options.filter((o) => wanted.includes(o.id));
    const gone = picked.find((o) => !o.isAvailable);
    if (gone) return { ok: false, message: `${gone.name} is not available right now.`, groupId: group.id };
    if (picked.length < group.min) return { ok: false, message: group.min === 1 ? `Please choose: ${group.name}.` : `Please choose ${group.min} for "${group.name}".`, groupId: group.id };
    if (picked.length > group.max) return { ok: false, message: `You can choose up to ${group.max} for "${group.name}".`, groupId: group.id };
    for (const o of picked) {
      chosen.push({ group: group.name, name: o.name, priceInPaise: o.priceInPaise });
      ids.push(o.id);
    }
  }
  return { ok: true, optionIds: ids.sort(), chosen, addInPaise: chosen.reduce((sum, c) => sum + c.priceInPaise, 0) };
}

/** A product that cannot be served because a required group has nothing left. */
export const choicesBlocked = (groups: ChoiceGroup[]): boolean => groups.some((g) => g.options.filter((o) => o.isAvailable).length < g.min);

/** One line of text without control characters. */
export const cleanNote = (raw: unknown): string => (typeof raw === "string" ? raw.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, MAX_NOTE) : "");

export function readChosen(raw: unknown): ChosenOption[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((c) => (c && typeof c === "object" && typeof (c as ChosenOption).name === "string" ? [{ group: String((c as ChosenOption).group ?? ""), name: (c as ChosenOption).name, priceInPaise: Number((c as ChosenOption).priceInPaise) || 0 }] : []));
}
