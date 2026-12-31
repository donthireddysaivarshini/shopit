import { createTemplate, section, withBlocks } from "../shared/build";
import { foodHeader } from "../shared/header-sections";
import { productMainWith } from "../shared/product-main";
import * as shared from "../shared/sections";
import * as own from "./sections";

/** Made for ordering: open or closed, the whole menu on one page, extras with prices, delivery or pickup. */
export const foodManifest = createTemplate({
  key: "food",
  name: "Food & Restaurant",
  look: {
    colors: { background: "#ffffff", text: "#2a1a14", primary: "#b3261e", primaryText: "#ffffff", accent: "#f2b233", accentText: "#2a1a14", surface: "#fdf1e3", mutedText: "#6b564c", border: "#ecdccb", sale: "#b3261e" },
    typography: { headingFont: "poppins", bodyFont: "nunito-sans", logoFont: "poppins", quoteFont: "poppins", baseSize: 15, headingCase: "normal", letterSpacing: "normal" },
    buttons: { shape: "pill", textCase: "normal" }, shape: { corners: "rounded" }, layout: { containerWidth: "default", sectionSpacing: "comfortable", productGridGap: "normal" },
    productCard: { imageRatio: "1/1", showWishlist: false },
  },
  without: ["hero_slider", "brand_timeline"],
  sections: {
    header: foodHeader, foodHero: own.foodHero, menuCard: own.menuCard, visitUs: own.visitUs,
    product: productMainWith({ showBuyNow: false, showWishlist: false, showSku: false, showPincodeCheck: false, galleryLayout: "bottom", imageFit: "cover" }, { description: "About this dish", facts: "Good to know" }),
  },
  home: () => [
    ["hero", section(own.foodHero, { heading: "Hungry? We are cooking." })],
    ["categories", section(shared.categoryCircles, { heading: "What are you in the mood for?", desktopLayout: "circles" })],
    ["favourites", section(shared.productCarousel, { heading: "Everybody's favourites", collection: "handle:best-sellers", layout: "grid" })],
    ["menu", section(own.menuCard)],
    ["quotes", section(shared.testimonials, { colorScheme: "default", eyebrow: "", heading: "What guests say" })],
    ["visit", section(own.visitUs)],
  ],
  pages: () => ({
    collection: { main: { showBreadcrumb: false, columnsMobile: "1", filterAvailability: true } },
    product: { after: [["related", section(shared.relatedProducts, { heading: "Goes well with it" })], ["reviews", section(shared.productReviews)]] },
  }),
  footer: () => withBlocks(section(shared.footer, { colorScheme: "muted" }), shared.footer, [{ type: "brand" }, { type: "menu_column" }, { type: "contact", settings: { heading: "Contact" } }]),
});
