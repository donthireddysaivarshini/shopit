import { createTemplate, section } from "../shared/build";
import { classicHeader } from "../shared/header-sections";
import { productMainWith } from "../shared/product-main";
import * as shared from "../shared/sections";
import * as own from "./sections";

/** A store with many departments: search first, prices and stock in sight, everything where people expect it. */
export const classicManifest = createTemplate({
  key: "classic",
  name: "Classic",
  look: {
    colors: { background: "#ffffff", text: "#1b2430", primary: "#1d4e89", primaryText: "#ffffff", accent: "#f4b740", accentText: "#1b2430", surface: "#f2f5f9", mutedText: "#556170", border: "#d9e0e8", sale: "#b3261e" },
    typography: { headingFont: "work-sans", bodyFont: "inter", logoFont: "work-sans", quoteFont: "work-sans", headingCase: "normal", letterSpacing: "normal" },
    buttons: { shape: "rounded", textCase: "normal" }, shape: { corners: "soft" }, layout: { containerWidth: "default", sectionSpacing: "compact", productGridGap: "normal" },
    productCard: { imageRatio: "1/1" },
  },
  without: ["category_circles"],
  sections: {
    header: classicHeader, offerHero: own.offerHero, deals: own.deals, budgets: own.budgets,
    // The same section with other first values: small tiles for many departments.
    categories: { ...shared.categoryCircles, settings: shared.categoryCircles.settings.map((d) => ({ ...d, ...({ heading: { default: "Shop by department" }, desktopColumns: { default: "6" }, showAccentBorder: { default: false }, mobileLayout: { default: "grid" } } as Record<string, object>)[d.id] })) as never },
    product: productMainWith({ galleryLayout: "bottom" }, { description: "About this item", specs: "Details" }),
  },
  home: (defs) => {
    const hero = section(own.offerHero, { heading: "Everything for every day", buttonLabel: "Shop now", buttonLink: { kind: "all_products" } });
    return [
      ["hero", hero],
      ["categories", section(defs.category_circles)],
      ["deals", section(own.deals)],
      ["best-sellers", section(shared.productCarousel, { heading: "Best sellers", source: "collection", collection: "handle:best-sellers", layout: "grid" })],
      ["budgets", section(own.budgets)],
      ["new-arrivals", section(shared.productCarousel, { heading: "New arrivals" })],
      ["promises", section(shared.trustBadges)],
      ["recent", section(shared.recentlyViewed)],
    ];
  },
  pages: () => ({
    collection: { main: { filterLayout: "sidebar", filterDiscount: true, filterBrand: true, filterCategory: true, pagination: "numbered" } },
    product: { after: [["related", section(shared.relatedProducts, { heading: "Similar products" })], ["reviews", section(shared.productReviews)], ["recent", section(shared.recentlyViewed)]] },
  }),
});
