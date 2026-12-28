import type { StoreThemeDocument } from "@/templates/core/types";

/**
 * Neutral Fashion storefront preset (ADR-008, ADR-010).
 * Contains ZERO merchant-specific text, images, links, or reference brand strings (Rule 9).
 */
export const FASHION_DEFAULT_THEME_DOCUMENT: StoreThemeDocument = {
  schemaVersion: 1,
  templateKey: "fashion",
  tokens: {
    background: "#FFFFFF",
    foreground: "#111111",
    surface: "#F5F5F5",
    muted: "#595959",
    accent: "#F5C800",
    accentForeground: "#111111",
    border: "#E5E5E5",
    displayFont: "Jost",
    bodyFont: "DM Sans",
    editorialFont: "Playfair Display",
    radius: "none",
    containerMaxWidth: "wide",
  },
  sections: [
    {
      id: "fashion-announcement",
      type: "announcement-bar",
      enabled: true,
      settings: {
        // Empty until the merchant writes one; the store's own announcement is used when set.
        text: "",
        href: "",
      },
    },
    {
      id: "fashion-hero",
      type: "hero-banner",
      enabled: true,
      settings: {
        eyebrow: "New Collection",
        headline: "Welcome to our store.",
        subtext: "",
        ctaLabel: "Shop catalogue",
        ctaHref: "#catalogue",
        imageUrl: "",
      },
    },
    {
      id: "fashion-categories",
      type: "category-strip",
      enabled: true,
      settings: {
        heading: "Curated Edits",
        categorySlugs: [],
      },
    },
    {
      id: "fashion-grid",
      type: "product-grid",
      enabled: true,
      settings: {
        heading: "Featured Pieces",
        columns: "3",
        productIds: [],
        showFilters: true,
      },
    },
    {
      id: "fashion-editorial",
      type: "editorial-split",
      // Off until merchants can edit it: the text would describe every store's products alike.
      enabled: false,
      settings: {
        eyebrow: "About us",
        heading: "Your story goes here.",
        body: "Tell shoppers what makes your products special.",
        ctaLabel: "Browse all styles",
        ctaHref: "#catalogue",
        imageUrl: "",
        imageSide: "right",
      },
    },
    {
      id: "fashion-promises",
      type: "feature-strip",
      enabled: true,
      settings: {
        // Empty means: show only what the store settings really offer (src/lib/store-promises.ts).
        items: [],
      },
    },
  ],
};
