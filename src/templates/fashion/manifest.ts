import { PAGE_TEMPLATES, type SectionInstance, type SectionList, type StoredSettings, type TemplateManifest, type ThemeDocument } from "../core/define";
import { defaultSettings, newSection } from "../core/document";
import { s, type ResolvedSettings } from "../core/settings";
import * as sections from "./sections";

/** Store-wide settings of the fashion template (FASHION_TEMPLATE_SPECIFICATION §3). */
const BRAND = [
  s.image("logo", "Logo", { info: "Empty: the name of your store." }),
  s.range("logoWidthDesktop", "Logo width on computers", 40, 300, 140, { step: 5, unit: "px" }),
  s.range("logoWidthMobile", "Logo width on phones", 40, 200, 110, { step: 5, unit: "px" }),
  s.image("favicon", "Browser tab symbol"),
  s.image("socialImage", "Photo for shared links"),
] as const;
const COLORS = [
  s.color("background", "Page background", "#ffffff"),
  s.color("text", "Text", "#000000"),
  s.color("primary", "Main colour", "#000000", { info: "Buttons, announcement bar and footer." }),
  s.color("primaryText", "Text on the main colour", "#ffffff"),
  s.color("accent", "Accent", "#f5c800"),
  s.color("accentText", "Text on the accent", "#000000"),
  s.color("surface", "Soft background", "#f5f5f5"),
  s.color("mutedText", "Quiet text", "#555555"),
  s.color("border", "Lines", "#e1e1e1"),
  s.color("sale", "Sale badge", "#d1242a"),
] as const;
const TYPOGRAPHY = [
  s.font("headingFont", "Headings", "jost"),
  s.font("bodyFont", "Text", "dm-sans"),
  s.font("logoFont", "Text logo and large headings", "playfair-display"),
  s.font("quoteFont", "Quotes", "poppins"),
  s.range("baseSize", "Text size", 14, 18, 14, { unit: "px" }),
  s.select("scale", "Heading size", [{ value: "compact", label: "Compact" }, { value: "default", label: "Normal" }, { value: "large", label: "Large" }], "default"),
  s.select("headingCase", "Headings in", [{ value: "uppercase", label: "Capitals" }, { value: "normal", label: "Normal letters" }], "uppercase"),
  s.select("letterSpacing", "Space between letters in headings", [{ value: "wide", label: "Wide" }, { value: "normal", label: "Normal" }], "wide"),
] as const;
const BUTTONS = [
  s.select("shape", "Shape", [{ value: "square", label: "Square" }, { value: "rounded", label: "Rounded" }, { value: "pill", label: "Pill" }], "square"),
  s.select("style", "Style", [{ value: "solid", label: "Filled" }, { value: "outline", label: "Outline" }], "solid"),
  s.select("textCase", "Text in", [{ value: "uppercase", label: "Capitals" }, { value: "normal", label: "Normal letters" }], "uppercase"),
] as const;
const SHAPE = [
  s.select("corners", "Corners of photos, cards and fields", [{ value: "square", label: "Square" }, { value: "soft", label: "Soft" }, { value: "rounded", label: "Rounded" }], "square"),
] as const;
const LAYOUT = [
  s.select("containerWidth", "Page width", [{ value: "narrow", label: "Narrow" }, { value: "default", label: "Normal" }, { value: "wide", label: "Wide" }, { value: "full", label: "Full" }], "wide"),
  s.select("sectionSpacing", "Space between sections", [{ value: "compact", label: "Little" }, { value: "comfortable", label: "Normal" }, { value: "spacious", label: "Much" }], "comfortable"),
  s.select("productGridGap", "Space between products", [{ value: "tight", label: "Tight" }, { value: "normal", label: "Normal" }], "tight"),
  s.checkbox("animations", "Movement and fading", true),
] as const;
const PRODUCT_CARD = [
  s.select("imageRatio", "Photo shape", [{ value: "3/4", label: "3:4" }, { value: "4/5", label: "4:5" }, { value: "1/1", label: "Square" }], "3/4"),
  s.checkbox("secondImageOnHover", "Second photo under the mouse", true),
  s.checkbox("showBadges", "Badges (new, sale, sold out)", true),
  s.checkbox("showRating", "Stars", true),
  s.checkbox("showWishlist", "Wishlist heart", true),
  s.checkbox("showSwatches", "Colour dots", true),
] as const;
const SOCIAL = [
  s.text("instagram", "Instagram name", 40, "", { info: "For example my.store" }),
  s.text("facebook", "Facebook page name", 60),
  s.text("youtube", "YouTube channel name", 60),
  s.checkbox("whatsappButton", "WhatsApp button", true, { info: "Uses the WhatsApp number of your store settings." }),
  s.checkbox("backToTop", "Back to top button", false),
] as const;

const globals = [
  { id: "brand", label: "Logo", settings: BRAND },
  { id: "colors", label: "Colours", settings: COLORS },
  { id: "typography", label: "Fonts", settings: TYPOGRAPHY },
  { id: "buttons", label: "Buttons", settings: BUTTONS },
  { id: "shape", label: "Corners", settings: SHAPE },
  { id: "layout", label: "Layout", settings: LAYOUT },
  { id: "productCard", label: "Product cards", settings: PRODUCT_CARD },
  { id: "social", label: "Social media", settings: SOCIAL },
] as const;

export type FashionGlobals = { [G in (typeof globals)[number] as G["id"]]: ResolvedSettings<G["settings"]> };

const list = (entries: [string, SectionInstance][]): SectionList => ({ order: entries.map(([id]) => id), sections: Object.fromEntries(entries) });
const section = (def: Parameters<typeof newSection>[0], settings?: StoredSettings): SectionInstance => newSection(def, settings);

/** The look of the reference shop with neutral words. Empty sections stay hidden until the merchant fills them. */
function preset(): ThemeDocument {
  const hero = section(sections.heroSlider);
  Object.assign(hero.blocks!["slide-1"].settings, { heading: "Welcome to our store", buttonLabel: "Shop now", buttonLink: { kind: "all_products" } });
  return {
    schemaVersion: 1,
    settings: Object.fromEntries(globals.map((g) => [g.id, defaultSettings(g.settings)])),
    groups: {
      header: list([["announcement", section(sections.announcementBar)], ["header", section(sections.header)]]),
      footer: list([["footer", section(sections.footer)]]),
    },
    templates: {
      ...(Object.fromEntries(PAGE_TEMPLATES.map((key) => [key, list([])])) as ThemeDocument["templates"]),
      home: list([
        ["hero", hero],
        ["categories", section(sections.categoryCircles)],
        ["quote-1", section(sections.editorialQuote)],
        ["new-arrivals", section(sections.productCarousel)],
        ["story", section(sections.brandStory)],
        ["quote-2", section(sections.editorialQuote, { colorScheme: "inverse" })],
        ["best-sellers", section(sections.productCarousel, { heading: "Best sellers", collection: "handle:best-sellers", layout: "grid" })],
        ["journey", section(sections.brandTimeline)],
        ["quote-3", section(sections.editorialQuote)],
        ["customer-love", section(sections.testimonials)],
        ["promises", section(sections.trustBadges)],
        ["recent", section(sections.recentlyViewed)],
      ]),
      collection: list([["main", section(sections.collectionMain)]]),
      product: list([
        ["main", section(sections.productMain)],
        ["reviews", section(sections.productReviews)],
        ["related", section(sections.relatedProducts)],
        ["recent", section(sections.recentlyViewed)],
      ]),
      search: list([["main", section(sections.searchMain)]]),
      cart: list([["main", section(sections.cartMain)]]),
      page: list([["main", section(sections.pageMain)]]),
      policy: list([["main", section(sections.policyMain)]]),
      notFound: list([["main", section(sections.notFoundMain)]]),
    },
  };
}

export const fashionManifest: TemplateManifest = {
  key: "fashion",
  name: "Fashion",
  schemaVersion: 1,
  globals,
  sections: Object.fromEntries(Object.values(sections).map((def) => [def.type, def])),
  migrations: [],
  preset,
};
