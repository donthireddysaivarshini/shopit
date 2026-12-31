import { createTemplate, section } from "../shared/build";
import { minimalHeader } from "../shared/header-sections";
import { productMainWith } from "../shared/product-main";
import * as shared from "../shared/sections";
import * as own from "./sections";

/** Few things, well shown: large photos, one typeface, words beside pictures and never on them. */
export const minimalManifest = createTemplate({
  key: "minimal",
  name: "Minimal",
  look: {
    colors: { background: "#fcfcfb", text: "#20211f", primary: "#20211f", primaryText: "#ffffff", accent: "#8f9c8a", accentText: "#14160f", surface: "#eeefec", mutedText: "#5f625c", border: "#dcddd8", sale: "#9c3b2e" },
    typography: { headingFont: "karla", bodyFont: "karla", logoFont: "karla", quoteFont: "karla", baseSize: 16, scale: "large", headingCase: "normal", letterSpacing: "normal" },
    buttons: { shape: "square", textCase: "normal" }, layout: { containerWidth: "wide", sectionSpacing: "spacious", productGridGap: "normal" },
    productCard: { imageRatio: "4/5", showWishlist: false, showRating: false },
  },
  without: ["hero_slider"],
  sections: {
    header: minimalHeader, leadImage: own.leadImage, objectStory: own.objectStory, imagePair: own.imagePair,
    product: productMainWith({ galleryLayout: "stacked", showBuyNow: false, showSku: false }, { description: "About", specs: "Material and size" }),
  },
  home: () => [
    ["hero", section(own.leadImage, { heading: "Made to stay", buttonLabel: "See everything", buttonLink: { kind: "all_products" } })],
    ["new-arrivals", section(shared.productCarousel, { heading: "New", layout: "grid" })],
    ["story", section(own.objectStory)],
    ["quote", section(shared.editorialQuote, { showRules: false })],
    ["pair", section(own.imagePair)],
    ["best-sellers", section(shared.productCarousel, { heading: "Often chosen", collection: "handle:best-sellers", layout: "grid" })],
    ["text", section(shared.imageWithText)],
  ],
  pages: () => ({
    collection: { main: { columnsDesktop: "3", columnsMobile: "1", showBreadcrumb: false } },
    product: { after: [["related", section(shared.relatedProducts, { heading: "Goes with it" })], ["reviews", section(shared.productReviews)]] },
  }),
  footer: () => section(shared.footer, { colorScheme: "default" }),
});
