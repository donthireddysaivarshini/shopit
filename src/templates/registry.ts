import { boldManifest } from "./bold/manifest";
import { classicManifest } from "./classic/manifest";
import type { DesignKey, TemplateManifest } from "./core/define";
import { electronicsManifest } from "./electronics/manifest";
import { fashionManifest } from "./fashion/manifest";
import { foodManifest } from "./food/manifest";
import { minimalManifest } from "./minimal/manifest";

/** All templates run on the same engine; each brings its own design, sections and first pages. */
export const MANIFESTS: Record<DesignKey, TemplateManifest> = {
  fashion: fashionManifest, classic: classicManifest, minimal: minimalManifest, bold: boldManifest, food: foodManifest, electronics: electronicsManifest,
};

export const getManifest = (templateKey: string): TemplateManifest | null => (Object.hasOwn(MANIFESTS, templateKey) ? MANIFESTS[templateKey as DesignKey] : null);
