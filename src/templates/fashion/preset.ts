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
        text: "Complimentary shipping on prepaid orders above the store threshold",
        href: "#catalogue",
      },
    },
    {
      id: "fashion-hero",
      type: "hero-banner",
      enabled: true,
      settings: {
        eyebrow: "New Collection",
        headline: "Clean silhouettes built for everyday wear.",
        subtext: "Thoughtful cuts and breathable fabrics designed to move effortlessly from morning to evening.",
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
      enabled: true,
      settings: {
        eyebrow: "Material & Craft",
        heading: "Made in small batches with lasting comfort.",
        body: "Explore versatile wardrobe staples tailored for everyday rotation, easy layering, and repeat wear.",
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
        items: [
          { title: "Fast dispatch", description: "Orders processed and shipped promptly from the store warehouse." },
          { title: "Easy exchanges", description: "Simple size and fit support under the store return policy." },
          { title: "Secure checkout", description: "Multiple trusted online payment options and Cash on Delivery." },
        ],
      },
    },
  ],
};
