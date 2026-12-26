import { SECTION_REGISTRY } from "./registry";
import type { ResolvedSection, StoreThemeDocument, ThemeResolutionContext } from "./types";

/**
 * Resolves a StoreThemeDocument into safe, render-ready sections.
 * Tolerates deleted category/product references by pruning them and emitting warnings
 * rather than crashing the live storefront (TC-09).
 */
export function resolveThemeSections(
  doc: StoreThemeDocument,
  context: ThemeResolutionContext
): ResolvedSection[] {
  const resolved: ResolvedSection[] = [];

  for (const section of doc.sections) {
    if (!section.enabled) continue;

    const def = SECTION_REGISTRY[section.type];
    if (!def) continue;

    const parsed = def.settingsSchema.safeParse(section.settings);
    const settings: Record<string, unknown> = parsed.success
      ? { ...parsed.data }
      : { ...def.defaultSettings };
    const warnings: string[] = [];

    if (!parsed.success) {
      warnings.push(`Fell back to defaults for invalid settings on section "${section.id}".`);
    }

    if (section.type === "category-strip" && Array.isArray(settings.categorySlugs)) {
      const slugs = settings.categorySlugs.filter((s): s is string => typeof s === "string");
      const valid = slugs.filter((slug) => context.availableCategorySlugs.has(slug));
      if (valid.length < slugs.length) {
        warnings.push("Some referenced categories no longer exist and were omitted.");
      }
      settings.categorySlugs = valid;
    }

    if (section.type === "product-grid" && Array.isArray(settings.productIds)) {
      const ids = settings.productIds.filter((id): id is string => typeof id === "string");
      const valid = ids.filter((id) => context.availableProductIds.has(id));
      if (valid.length < ids.length) {
        warnings.push("Some referenced products no longer exist and were omitted.");
      }
      settings.productIds = valid;
    }

    resolved.push({
      id: section.id,
      type: section.type,
      settings,
      warnings,
    });
  }

  return resolved;
}
