import type { ProductQuery, StoredSettings } from "../core/define";
import { COLOR_SCHEMES, s, type ResolvedImage } from "../core/settings";

/** Pieces that many sections are made of. Not in sections.ts, because every export there is a section. */
const SCHEME_LABELS = { default: "Page colours", muted: "Soft background", inverse: "Dark band", accent: "Accent colour" };
const SPACES = [
  { value: "none", label: "None" },
  { value: "small", label: "Small" },
  { value: "medium", label: "Medium" },
  { value: "large", label: "Large" },
] as const;
export const ALIGN = [
  { value: "left", label: "Left" },
  { value: "center", label: "Centre" },
  { value: "right", label: "Right" },
] as const;

export const scheme = (fallback: (typeof COLOR_SCHEMES)[number] = "default") =>
  s.select("colorScheme", "Colours", [
    { value: "default", label: SCHEME_LABELS.default },
    { value: "muted", label: SCHEME_LABELS.muted },
    { value: "inverse", label: SCHEME_LABELS.inverse },
    { value: "accent", label: SCHEME_LABELS.accent },
  ], fallback);

/** Settings that every free section has (§5). */
export const frame = (colorScheme: (typeof COLOR_SCHEMES)[number] = "default", space: (typeof SPACES)[number]["value"] = "medium") =>
  [
    scheme(colorScheme),
    s.select("paddingTop", "Space above", SPACES, space),
    s.select("paddingBottom", "Space below", SPACES, space),
    s.select("visibility", "Show on", [
      { value: "all", label: "All screens" },
      { value: "desktop", label: "Computers only" },
      { value: "mobile", label: "Phones only" },
    ], "all"),
    s.checkbox("animate", "Fade in while scrolling", true),
  ] as const;
export const headings = (heading = "", subheading = "") => [s.text("heading", "Heading", 80, heading), s.text("subheading", "Text below the heading", 160, subheading)] as const;

export const FREE = ["home", "page"] as const;
export const noImage = (image: ResolvedImage | null) => image === null;

export const productSource = (st: StoredSettings): ProductQuery | null => {
  const limit = Number(st.limit);
  switch (st.source) {
    case "newest":
    case "best_selling":
    case "on_sale":
      return { source: st.source, limit };
    case "manual":
      return { source: "manual", productIds: st.products as string[], limit };
    default:
      return st.collection ? { source: "collection", collection: String(st.collection), limit } : null;
  }
};
