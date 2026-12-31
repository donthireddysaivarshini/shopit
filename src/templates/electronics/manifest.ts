import { deals } from "../classic/sections";
import { createTemplate, section } from "../shared/build";
import { electronicsHeader } from "../shared/header-sections";
import { productMainWith } from "../shared/product-main";
import * as shared from "../shared/sections";
import * as own from "./sections";

/** Facts first: specifications on cards, filters by them, a sheet in groups and a real comparison. */
export const electronicsManifest = createTemplate({
  key: "electronics",
  name: "Electronics",
  look: {
    colors: { background: "#ffffff", text: "#101820", primary: "#0b57d0", primaryText: "#ffffff", accent: "#3fd0b6", accentText: "#06231e", surface: "#eef2f6", mutedText: "#52606d", border: "#d5dde5", sale: "#b3261e" },
    typography: { headingFont: "space-grotesk", bodyFont: "inter", logoFont: "space-grotesk", quoteFont: "space-grotesk", headingCase: "normal", letterSpacing: "normal" },
    buttons: { shape: "rounded", textCase: "normal" }, shape: { corners: "soft" }, layout: { containerWidth: "default", sectionSpacing: "comfortable", productGridGap: "normal" },
    productCard: { imageRatio: "1/1" },
  },
  sections: {
    header: electronicsHeader, spotlight: own.spotlight, brandRow: own.brandRow, compareTable: own.compareTable, deals,
    product: productMainWith({ galleryLayout: "bottom" }, { description: "Overview", specs: "Specifications" }),
  },
  home: (defs) => {
    const hero = section(defs.hero_slider, { aspectDesktop: "21/9" });
    Object.assign(hero.blocks!["slide-1"].settings, { heading: "Tech that fits your day", buttonLabel: "Shop now", buttonLink: { kind: "all_products" } });
    return [
      ["hero", hero],
      ["categories", section(shared.categoryCircles, { heading: "Browse by category", desktopColumns: "5", showAccentBorder: false })],
      ["best-sellers", section(shared.productCarousel, { heading: "Best sellers", collection: "handle:best-sellers", layout: "grid" })],
      ["spotlight", section(own.spotlight)],
      ["compare", section(own.compareTable)],
      ["deals", section(deals, { heading: "Reduced now" })],
      ["brands", section(own.brandRow)],
      ["promises", section(shared.trustBadges)],
      ["recent", section(shared.recentlyViewed)],
    ];
  },
  pages: () => ({
    collection: { main: { filterLayout: "sidebar", filterBrand: true, filterDiscount: true, columnsDesktop: "3" } },
    product: { after: [["related", section(shared.relatedProducts, { heading: "Similar products" })], ["reviews", section(shared.productReviews)], ["recent", section(shared.recentlyViewed)]] },
  }),
});
