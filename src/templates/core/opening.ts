import type { SectionInstance, TemplateManifest, ThemeDocument } from "./define";
import type { SettingDef } from "./settings";

/**
 * The first thing shoppers see is another section in every template, but it always has a headline, a text,
 * a photo and a button. The setup wizard and designs from before ask here where they are kept.
 */
type Fields = { heading: string; text: string; image: string; mobileImage?: string; button: string };
const OPENING: Record<string, { block?: string; fields: Fields }> = {
  hero_slider: { block: "slide", fields: { heading: "heading", text: "subheading", image: "desktopImage", mobileImage: "mobileImage", button: "buttonLabel" } },
  offer_hero: { fields: { heading: "heading", text: "text", image: "image", button: "buttonLabel" } },
  lead_image: { fields: { heading: "heading", text: "text", image: "image", mobileImage: "mobileImage", button: "buttonLabel" } },
  campaign: { fields: { heading: "heading", text: "text", image: "image", mobileImage: "mobileImage", button: "buttonLabel" } },
  food_hero: { fields: { heading: "heading", text: "text", image: "image", button: "buttonLabel" } },
};

export type Opening = { sectionId: string; blockId: string | null; fields: Fields; defs: readonly SettingDef[]; settings: SectionInstance["settings"] };

/** Null when the merchant took the opening section away. */
export function findOpening(manifest: TemplateManifest, document: ThemeDocument): Opening | null {
  const { order, sections } = document.templates.home;
  for (const sectionId of order) {
    const section = sections[sectionId];
    const known = OPENING[section.type];
    if (!known || section.disabled) continue;
    const def = manifest.sections[section.type];
    if (!known.block) return { sectionId, blockId: null, fields: known.fields, defs: def.settings, settings: section.settings };
    const blockId = section.blockOrder?.find((id) => !section.blocks![id].disabled);
    if (blockId) return { sectionId, blockId, fields: known.fields, defs: def.blocks.find((b: { type: string }) => b.type === known.block)!.settings, settings: section.blocks![blockId].settings };
  }
  return null;
}
