import type { TemplateManifest } from "./core/define";
import { fashionManifest } from "./fashion/manifest";

/** Templates made of sections. The other templates keep their fixed components (ADR-008). */
const MANIFESTS: Record<string, TemplateManifest> = { fashion: fashionManifest };

export const getManifest = (templateKey: string): TemplateManifest | null => (Object.hasOwn(MANIFESTS, templateKey) ? MANIFESTS[templateKey] : null);
