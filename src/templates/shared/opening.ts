import type { RenderedSection } from "@/lib/themes/resolve";
import type { ResolvedImage } from "../core/settings";

/** Sections that open a page with large words. Each template has its own; the words mean the same. */
const OPENING = ["hero_slider", "offer_hero", "lead_image", "campaign", "food_hero"];
type Words = { heading?: string; subheading?: string; text?: string; desktopImage?: ResolvedImage | null; image?: ResolvedImage | null };
const wordsOf = (s: RenderedSection) => ((s.type === "hero_slider" ? s.blocks[0]?.settings : s.settings) ?? {}) as Words;

/** The first one with a heading carries the main heading of the page. */
export const openingSection = (sections: RenderedSection[]): RenderedSection | undefined => sections.find((s) => !s.empty && OPENING.includes(s.type) && Boolean(wordsOf(s).heading));

/** What search results and shared links show when the merchant wrote nothing of their own. */
export function openingWords(sections: RenderedSection[]): { heading?: string; text?: string; image: ResolvedImage | null } {
  const section = sections.find((s) => !s.empty && OPENING.includes(s.type));
  const { heading, subheading, text, desktopImage, image } = section ? wordsOf(section) : {};
  return { heading, text: subheading ?? text, image: desktopImage ?? image ?? null };
}
