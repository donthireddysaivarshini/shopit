import { createTemplate, section } from "../shared/build";
import { boldHeader } from "../shared/header-sections";
import { productMainWith } from "../shared/product-main";
import * as shared from "../shared/sections";
import * as own from "./sections";

/** Posters instead of pages: one campaign at a time, very large words, blocks of colour. */
export const boldManifest = createTemplate({
  key: "bold",
  name: "Bold",
  look: {
    colors: { background: "#ffffff", text: "#0b0b0c", primary: "#ff4a1c", primaryText: "#0b0b0c", accent: "#1f2bd6", accentText: "#ffffff", surface: "#ececef", mutedText: "#515156", border: "#0b0b0c", sale: "#c8102e" },
    typography: { headingFont: "anton", bodyFont: "inter", logoFont: "anton", quoteFont: "anton", baseSize: 15, scale: "large", headingCase: "uppercase", letterSpacing: "normal" },
    buttons: { shape: "square", textCase: "uppercase" }, layout: { containerWidth: "full", sectionSpacing: "comfortable", productGridGap: "normal" },
    productCard: { imageRatio: "1/1" },
  },
  without: ["hero_slider"],
  sections: {
    header: boldHeader, campaign: own.campaign, ticker: own.ticker, launch: own.launch, splitCampaign: own.splitCampaign,
    product: productMainWith({ galleryLayout: "stacked", imageFit: "cover", showSku: false }, { description: "The product", specs: "Details" }),
  },
  home: () => [
    ["hero", section(own.campaign, { heading: "Move loud", buttonLabel: "Shop now", buttonLink: { kind: "all_products" } })],
    ["ticker", section(own.ticker)],
    ["new-arrivals", section(shared.productCarousel, { heading: "Just dropped", layout: "grid" })],
    ["launch", section(own.launch)],
    ["posters", section(own.splitCampaign)],
    ["best-sellers", section(shared.productCarousel, { heading: "Most wanted", collection: "handle:best-sellers" })],
    ["story", section(shared.imageWithText)],
    ["newsletter", section(shared.newsletter, { heading: "Hear it first", colorScheme: "accent" })],
  ],
  pages: () => ({
    collection: { main: { columnsDesktop: "3", showBreadcrumb: false } },
    product: { after: [["related", section(shared.relatedProducts, { heading: "Wear it with" })], ["reviews", section(shared.productReviews)]] },
  }),
});
