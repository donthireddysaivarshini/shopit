import { s } from "../core/settings";
import { productMain } from "./sections";

/**
 * The product page of a template that does not sell clothes: the same switches, other first values, and
 * parts that fit what is sold. "specs" is the sheet of details in groups, "facts" the marks of a dish.
 */
export function productMainWith(first: Record<string, unknown>, titles: { description: string; specs?: string; facts?: string }) {
  const settings = productMain.settings.map((def) => (def.id in first ? { ...def, default: first[def.id] } : def)) as unknown as typeof productMain.settings;
  const title = (label: string) => [s.text("title", "Title", 60, label)] as const;
  const blocks = [
    { type: "description", name: "Product details", max: 1, settings: title(titles.description) },
    ...(titles.specs ? [{ type: "specs", name: "Specifications", max: 1, settings: title(titles.specs) }] : []),
    ...(titles.facts ? [{ type: "facts", name: "Diet, allergens and more", max: 1, settings: title(titles.facts) }] : []),
    ...productMain.blocks.filter((b) => ["shipping_returns", "text", "page"].includes(b.type)),
  ];
  return { ...productMain, settings, blocks, startWith: blocks.filter((b) => !["text", "page"].includes(b.type)).map((b) => ({ type: b.type })) } as unknown as typeof productMain;
}
