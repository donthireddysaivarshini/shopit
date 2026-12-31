import { defineSection, type ProductQuery, type StoredSettings } from "../core/define";
import { COLOR_SCHEMES, s, type ResolvedImage } from "../core/settings";

/**
 * The sections every template can use: its settings, items and limits
 * (FASHION_TEMPLATE_SPECIFICATION §4-§8). No store content belongs in this file.
 */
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

export const announcementBar = defineSection({
  type: "announcement_bar",
  name: "Announcement bar",
  allowedIn: ["header"],
  max: 1,
  settings: [
    s.range("rotateSeconds", "Seconds per message", 3, 10, 4),
    scheme("inverse"),
    s.checkbox("dismissible", "Shoppers can close it", false),
    s.select("showOn", "Show on", [{ value: "all", label: "All pages" }, { value: "home", label: "Home page only" }], "all"),
  ],
  blocks: [
    {
      type: "message",
      name: "Message",
      max: 5,
      settings: [s.text("text", "Message", 120, "", { info: "Write {free_shipping_threshold} to show your real free delivery amount." }), s.link("link", "Link")],
    },
  ],
  startWith: [{ type: "message" }],
  isEmpty: ({ blocks }) => blocks.every((b) => !b.settings.text),
});

export const header = defineSection({
  type: "header",
  name: "Header",
  allowedIn: ["header"],
  max: 1,
  required: true,
  settings: [
    s.select("logoPosition", "Logo on computers", [{ value: "left", label: "Left" }, { value: "center", label: "Centre" }], "left"),
    s.checkbox("logoAccentDot", "Coloured dot after a text logo", true),
    s.menu("menu", "Menu", "main-menu"),
    s.checkbox("sticky", "Stay at the top while scrolling", true),
    s.select("searchStyle", "Search", [{ value: "box", label: "Box" }, { value: "icon", label: "Icon" }, { value: "none", label: "Hidden" }], "box"),
    s.checkbox("showAccount", "Show account", true),
    s.checkbox("showWishlist", "Show wishlist", true),
    s.checkbox("showCart", "Show bag", true),
    scheme(),
  ],
});

export const footer = defineSection({
  type: "footer",
  name: "Footer",
  allowedIn: ["footer"],
  max: 1,
  required: true,
  settings: [
    scheme("inverse"),
    s.checkbox("showPaymentIcons", "Show payment methods", true),
    s.checkbox("showPolicyLinks", "Show policy links", true),
    s.text("copyrightText", "Copyright line", 120, "© {year} {store_name}", { info: "{year} and {store_name} are filled in." }),
    s.checkbox("showPoweredBy", "Show \"Powered by Shopit\"", true),
  ],
  blocks: [
    { type: "brand", name: "Logo and tagline", max: 1, settings: [s.checkbox("showLogo", "Show logo", true), s.textarea("tagline", "Tagline", 200), s.checkbox("showSocial", "Show social media links", true)] },
    { type: "menu_column", name: "Menu", max: 3, settings: [s.text("heading", "Heading", 40, "Explore"), s.menu("menu", "Menu", "footer-menu")] },
    { type: "contact", name: "Contact", max: 1, settings: [s.text("heading", "Heading", 40, "Contact us"), s.textarea("address", "Address", 300, "", { info: "Phone and email come from your store settings." }), s.text("hours", "Opening hours", 80)] },
    { type: "text", name: "Text", max: 2, settings: [s.text("heading", "Heading", 40), s.richtext("text", "Text", 600)] },
    { type: "newsletter", name: "Newsletter", max: 1, settings: [s.text("heading", "Heading", 40, "Newsletter"), s.text("text", "Text", 160), s.text("buttonLabel", "Button", 30, "Sign up")] },
  ],
  startWith: [{ type: "brand" }, { type: "menu_column" }, { type: "contact" }],
});

export const heroSlider = defineSection({
  type: "hero_slider",
  name: "Hero slider",
  allowedIn: FREE,
  max: 1,
  settings: [
    s.checkbox("autoplay", "Change slides automatically", true),
    s.range("intervalSeconds", "Seconds per slide", 3, 10, 5),
    s.select("transition", "Change with", [{ value: "fade", label: "Fade" }, { value: "slide", label: "Slide" }], "fade"),
    s.select("aspectMobile", "Shape on phones", [{ value: "4/5", label: "4:5" }, { value: "1/1", label: "Square" }, { value: "9/16", label: "9:16" }], "4/5"),
    s.select("aspectDesktop", "Shape on computers", [{ value: "21/9", label: "21:9" }, { value: "16/9", label: "16:9" }, { value: "full", label: "Full height" }], "21/9"),
    s.checkbox("showArrows", "Show arrows", false),
    s.checkbox("showIndicators", "Show position marks", true),
    s.checkbox("pauseOnHover", "Pause under the mouse", true),
  ],
  blocks: [
    {
      type: "slide",
      name: "Slide",
      max: 6,
      settings: [
        s.image("desktopImage", "Photo", { info: "Best size: 2400 × 1030 pixels." }),
        s.image("mobileImage", "Photo for phones", { info: "Best size: 1080 × 1350 pixels. Empty: the photo above." }),
        s.text("heading", "Heading", 80),
        s.text("subheading", "Text", 160),
        s.text("buttonLabel", "Button", 30),
        s.link("buttonLink", "Button link"),
        s.select("textAlign", "Text position", ALIGN, "left"),
        s.select("textColor", "Text colour", [{ value: "light", label: "Light" }, { value: "dark", label: "Dark" }], "light"),
        s.range("overlayOpacity", "Darken the photo", 0, 60, 20, { step: 5, unit: "%" }),
        s.checkbox("linkWholeSlide", "The whole slide is a link", true),
      ],
    },
  ],
  startWith: [{ type: "slide" }],
  isEmpty: ({ blocks }) => blocks.every(({ settings }) => noImage(settings.desktopImage) && noImage(settings.mobileImage) && !settings.heading),
});

export const categoryCircles = defineSection({
  type: "category_circles",
  defaultCategories: true,
  name: "Shop by category",
  allowedIn: ["home"],
  max: 2,
  settings: [
    ...headings("Shop by category"),
    s.categoryList("categories", "Categories", 12, { info: "Empty: your top categories that have a photo." }),
    s.select("mobileLayout", "On phones", [{ value: "circles", label: "Row of circles" }, { value: "grid", label: "Grid" }], "circles"),
    s.select("desktopLayout", "On computers", [{ value: "grid", label: "Square tiles" }, { value: "circles", label: "Row of circles" }], "grid"),
    s.select("desktopColumns", "Tiles per row", [{ value: "3", label: "3" }, { value: "4", label: "4" }, { value: "5", label: "5" }, { value: "6", label: "6" }], "3"),
    s.checkbox("showAccentBorder", "Accent line below tiles", true),
    ...frame(),
  ],
  isEmpty: ({ settings }) => settings.categories.length === 0,
});

export const editorialQuote = defineSection({
  type: "editorial_quote",
  name: "Quote",
  allowedIn: FREE,
  settings: [s.text("quote", "Quote", 140), s.checkbox("showRules", "Lines beside the quote", true), ...frame("default", "large")],
  isEmpty: ({ settings }) => !settings.quote,
});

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

export const productCarousel = defineSection({
  type: "product_carousel",
  name: "Products",
  allowedIn: ["home", "page", "product", "cart"],
  settings: [
    ...headings("New arrivals"),
    s.select("source", "Show", [
      { value: "collection", label: "A collection" },
      { value: "newest", label: "Newest products" },
      { value: "best_selling", label: "Best sellers" },
      { value: "on_sale", label: "Products below MRP" },
      { value: "manual", label: "Products I choose" },
    ], "collection"),
    s.collection("collection", "Collection", "handle:new-arrivals"),
    s.productList("products", "Products", 12, { info: "Used when you choose the products yourself." }),
    s.range("limit", "Number of products", 4, 12, 4),
    s.select("layout", "Layout", [{ value: "carousel", label: "Row to swipe" }, { value: "grid", label: "Grid" }], "carousel"),
    s.checkbox("showViewAll", "Link to all products", true),
    s.text("viewAllLabel", "Text of the link", 30, "View all"),
    ...frame(),
  ],
  products: productSource,
  isEmpty: ({ products }) => products.length === 0,
});

export const featuredCollectionGrid = defineSection({
  type: "featured_collection_grid",
  name: "Featured collection",
  allowedIn: FREE,
  settings: [
    s.collection("collection", "Collection", "handle:new-arrivals"),
    s.text("heading", "Heading", 80, "", { info: "Empty: the name of the collection." }),
    s.range("rows", "Rows", 1, 4, 2),
    s.select("columns", "Products per row", [{ value: "3", label: "3" }, { value: "4", label: "4" }, { value: "5", label: "5" }], "4"),
    s.checkbox("showDescription", "Show the description", true),
    s.checkbox("showViewAll", "Link to all products", true),
    ...frame(),
  ],
  products: (st) => (st.collection ? { source: "collection", collection: String(st.collection), limit: Number(st.rows) * Number(st.columns) } : null),
  isEmpty: ({ products }) => products.length === 0,
});

export const brandStory = defineSection({
  type: "brand_story",
  name: "Brand story",
  allowedIn: FREE,
  max: 2,
  settings: [
    s.text("eyebrow", "Small text above", 60),
    s.text("heading", "Heading", 80),
    s.image("image", "Wide photo"),
    s.checkbox("parallax", "Photo moves slower than the page", true),
    s.text("buttonLabel", "Button", 30),
    s.link("buttonLink", "Button link"),
    ...frame("default", "large"),
  ],
  blocks: [{ type: "story", name: "Part of the story", max: 3, settings: [s.textarea("quote", "Large quote", 200), s.text("label", "Small text", 60), s.textarea("text", "Text", 1000)] }],
  startWith: [{ type: "story" }],
  isEmpty: ({ settings, blocks }) => !settings.heading && noImage(settings.image) && blocks.every((b) => !b.settings.quote && !b.settings.text),
});

export const brandTimeline = defineSection({
  type: "brand_timeline",
  name: "Timeline",
  allowedIn: FREE,
  max: 1,
  settings: [s.text("eyebrow", "Small text above", 60), s.text("heading", "Heading", 80), s.text("stageLabel", "Word before the number", 20, "Stage"), ...frame("default", "large")],
  blocks: [{ type: "stage", name: "Stage", max: 8, settings: [s.text("title", "Title", 80), s.textarea("text", "Text", 400)] }],
  startWith: [{ type: "stage" }],
  isEmpty: ({ blocks }) => blocks.every((b) => !b.settings.title && !b.settings.text),
});

export const testimonials = defineSection({
  type: "testimonials",
  name: "Customer quotes",
  allowedIn: FREE,
  max: 2,
  settings: [
    s.text("eyebrow", "Small text above", 60, "In their words"),
    s.text("heading", "Heading", 80, "Customer love"),
    s.select("source", "Quotes from", [{ value: "own", label: "The quotes below" }, { value: "reviews", label: "Reviews you show first" }], "own"),
    s.select("layout", "Layout", [{ value: "grid", label: "Three columns" }, { value: "carousel", label: "Row to swipe" }], "grid"),
    s.checkbox("showRating", "Show stars", true),
    s.checkbox("showPhoto", "Show photos", true),
    ...frame("inverse", "large"),
  ],
  blocks: [
    {
      type: "testimonial",
      name: "Quote",
      max: 12,
      settings: [s.textarea("quote", "What the customer said", 400), s.text("name", "Name", 60), s.text("location", "Place", 60), s.range("rating", "Stars", 1, 5, 5), s.image("photo", "Photo")],
    },
  ],
  startWith: [{ type: "testimonial" }],
  isEmpty: ({ blocks }) => blocks.every((b) => !b.settings.quote),
});

export const recentlyViewed = defineSection({
  type: "recently_viewed",
  name: "Recently viewed",
  allowedIn: ["home", "product", "cart"],
  max: 1,
  settings: [s.text("heading", "Heading", 80, "Continue shopping"), s.range("limit", "Number of products", 4, 8, 4), ...frame()],
});

export const collectionTiles = defineSection({
  type: "collection_tiles",
  name: "Picture tiles",
  allowedIn: FREE,
  settings: [
    ...headings(),
    s.select("layout", "Layout", [{ value: "2", label: "2 per row" }, { value: "3", label: "3 per row" }, { value: "4", label: "4 per row" }, { value: "mosaic", label: "One large, others small" }], "3"),
    ...frame(),
  ],
  blocks: [{ type: "tile", name: "Tile", max: 6, settings: [s.image("image", "Photo"), s.text("title", "Title", 60), s.link("link", "Link")] }],
  startWith: [{ type: "tile" }, { type: "tile" }, { type: "tile" }],
  isEmpty: ({ blocks }) => blocks.every((b) => noImage(b.settings.image)),
});

export const promoBanner = defineSection({
  type: "promo_banner",
  name: "Promotion banner",
  allowedIn: ["home", "collection", "page"],
  settings: [
    s.image("image", "Photo"),
    s.image("mobileImage", "Photo for phones"),
    s.text("heading", "Heading", 80),
    s.text("text", "Text", 200),
    s.text("buttonLabel", "Button", 30),
    s.link("buttonLink", "Button link"),
    s.select("textAlign", "Text position", ALIGN, "center"),
    s.select("height", "Height", [{ value: "small", label: "Small" }, { value: "medium", label: "Medium" }, { value: "large", label: "Large" }], "medium"),
    s.range("overlayOpacity", "Darken the photo", 0, 60, 30, { step: 5, unit: "%" }),
    ...frame("inverse"),
  ],
  isEmpty: ({ settings }) => noImage(settings.image) && !settings.heading,
});

export const imageWithText = defineSection({
  type: "image_with_text",
  name: "Photo with text",
  allowedIn: FREE,
  settings: [
    s.image("image", "Photo"),
    s.select("imageSide", "Photo on the", [{ value: "left", label: "Left" }, { value: "right", label: "Right" }], "left"),
    s.text("heading", "Heading", 80),
    s.richtext("text", "Text", 2000),
    s.text("buttonLabel", "Button", 30),
    s.link("buttonLink", "Button link"),
    ...frame(),
  ],
  isEmpty: ({ settings }) => noImage(settings.image) && !settings.heading && !settings.text,
});

const iconItem = <const T extends string>(type: T, name: string) => ({ type, name, max: 6, settings: [s.icon("icon", "Symbol", "sparkles"), s.text("title", "Title", 60), s.text("text", "Text", 160)] as const });

export const whyChooseUs = defineSection({
  type: "why_choose_us",
  name: "Why choose us",
  allowedIn: ["home", "page", "product"],
  max: 1,
  settings: [...headings(), ...frame("muted")],
  blocks: [iconItem("feature", "Reason")],
  startWith: [{ type: "feature" }, { type: "feature" }, { type: "feature" }],
  isEmpty: ({ blocks }) => blocks.every((b) => !b.settings.title),
});

export const trustBadges = defineSection({
  type: "trust_badges",
  name: "Service promises",
  allowedIn: ["home", "product", "cart"],
  max: 1,
  settings: [s.checkbox("automatic", "Show what my store settings really offer", true, { info: "For example free delivery and cash on delivery. Your own items are added after them." }), ...frame("default", "small")],
  blocks: [iconItem("badge", "Promise")],
});

export const video = defineSection({
  type: "video",
  name: "Video",
  allowedIn: FREE,
  settings: [...headings(), s.video("video", "YouTube video"), s.image("poster", "Photo before it plays"), ...frame()],
  isEmpty: ({ settings }) => settings.video === null,
});

export const newsletter = defineSection({
  type: "newsletter",
  name: "Newsletter",
  allowedIn: FREE,
  max: 1,
  settings: [
    s.text("heading", "Heading", 80, "Stay in touch"),
    s.text("text", "Text", 200),
    s.text("buttonLabel", "Button", 30, "Sign up"),
    s.text("successMessage", "After signing up", 120, "Thank you for signing up."),
    ...frame("muted"),
  ],
});

export const richText = defineSection({
  type: "rich_text",
  name: "Text",
  allowedIn: ["home", "collection", "product", "page"],
  settings: [
    s.text("heading", "Heading", 80),
    s.richtext("text", "Text", 5000),
    s.select("align", "Text position", ALIGN, "center"),
    s.select("width", "Width", [{ value: "narrow", label: "Narrow" }, { value: "wide", label: "Wide" }], "narrow"),
    ...frame(),
  ],
  isEmpty: ({ settings }) => !settings.heading && !settings.text,
});

// ---------- The main part of each page ----------

export const collectionMain = defineSection({
  type: "collection_main",
  name: "Product list",
  allowedIn: ["collection"],
  max: 1,
  required: true,
  settings: [
    s.checkbox("showBanner", "Photo of the collection as banner", false),
    s.checkbox("showDescription", "Show the description", true),
    s.checkbox("showBreadcrumb", "Show the path (Home / Kurtas)", true),
    s.checkbox("showSubcategories", "Show the categories below", true),
    s.select("columnsDesktop", "Products per row on computers", [{ value: "3", label: "3" }, { value: "4", label: "4" }, { value: "5", label: "5" }], "4"),
    s.select("columnsMobile", "Products per row on phones", [{ value: "1", label: "1" }, { value: "2", label: "2" }], "2"),
    s.select("pageSize", "Products per page", [{ value: "12", label: "12" }, { value: "24", label: "24" }, { value: "36", label: "36" }, { value: "48", label: "48" }], "24"),
    s.select("pagination", "More products with", [{ value: "load_more", label: "A \"Load more\" button" }, { value: "numbered", label: "Page numbers" }], "load_more"),
    s.select("filterLayout", "Filters", [{ value: "drawer", label: "Behind a button" }, { value: "sidebar", label: "Beside the products" }], "drawer"),
    s.checkbox("filterPrice", "Filter by price", true),
    s.checkbox("filterOptions", "Filter by size, colour and other options", true),
    s.checkbox("filterAvailability", "Filter by stock", true),
    s.checkbox("filterDiscount", "Filter by reduced price", false),
    s.checkbox("filterBrand", "Filter by brand", false),
    s.checkbox("filterCategory", "Filter by category", false),
    s.select("defaultSort", "First shown order", [
      { value: "featured", label: "Order of the collection" },
      { value: "newest", label: "Newest" },
      { value: "best-selling", label: "Best selling" },
      { value: "price-asc", label: "Lowest price" },
      { value: "price-desc", label: "Highest price" },
    ], "featured"),
  ],
});

export const searchMain = defineSection({
  type: "search_main",
  name: "Search results",
  allowedIn: ["search"],
  max: 1,
  required: true,
  settings: [s.select("columnsDesktop", "Products per row on computers", [{ value: "3", label: "3" }, { value: "4", label: "4" }, { value: "5", label: "5" }], "4")],
});

export const productMain = defineSection({
  type: "product_main",
  name: "Product",
  allowedIn: ["product"],
  max: 1,
  required: true,
  settings: [
    s.select("galleryLayout", "Small photos", [{ value: "left", label: "Left of the photo" }, { value: "bottom", label: "Below the photo" }, { value: "stacked", label: "All photos below each other" }], "left"),
    s.select("imageFit", "Photos", [{ value: "contain", label: "Show the whole photo" }, { value: "cover", label: "Fill the frame" }], "contain"),
    s.checkbox("enableZoom", "Open photos in full size", true),
    s.checkbox("stickyGallery", "Photos stay while scrolling", true),
    s.checkbox("showSku", "Show SKU", true),
    s.checkbox("showRatingSummary", "Show stars", true),
    s.checkbox("showQuantity", "Choose the quantity", true),
    s.checkbox("showBuyNow", "\"Buy now\" button", true),
    s.checkbox("showWishlist", "Wishlist button", true),
    s.checkbox("showShare", "Share button", false),
    s.checkbox("showPincodeCheck", "Delivery check by pincode", true, { info: "Shown when a courier is connected that knows where it delivers." }),
    s.checkbox("stickyAddToCartMobile", "Buy button stays visible on phones", true),
    s.range("lowStockThreshold", "Say \"Only 3 left\" from", 0, 20, 5, { info: "0 turns it off." }),
  ],
  blocks: [
    { type: "description", name: "Product details", max: 1, settings: [s.text("title", "Title", 60, "Product details")] },
    { type: "fabric_care", name: "Fabric and care", max: 1, settings: [s.text("title", "Title", 60, "Fabric & care")] },
    { type: "shipping_returns", name: "Delivery and returns", max: 1, settings: [s.text("title", "Title", 60, "Shipping & returns")] },
    { type: "text", name: "Own text", max: 5, settings: [s.text("title", "Title", 60), s.richtext("text", "Text", 2000)] },
    { type: "page", name: "Text of a page", max: 3, settings: [s.text("title", "Title", 60), s.page("page", "Page")] },
  ],
  startWith: [{ type: "description" }, { type: "fabric_care" }, { type: "shipping_returns" }],
});

export const productReviews = defineSection({
  type: "product_reviews",
  name: "Reviews",
  allowedIn: ["product"],
  max: 1,
  settings: [s.text("heading", "Heading", 80, "Customer reviews"), ...frame()],
});

export const relatedProducts = defineSection({
  type: "related_products",
  name: "Similar products",
  allowedIn: ["product"],
  max: 1,
  settings: [s.text("heading", "Heading", 80, "You may also like"), s.range("limit", "Number of products", 4, 8, 4), ...frame()],
});

export const cartMain = defineSection({
  type: "cart_main",
  name: "Bag",
  allowedIn: ["cart"],
  max: 1,
  required: true,
  settings: [s.checkbox("showFreeShippingBar", "Show how much is missing for free delivery", true), s.checkbox("showCoupon", "Discount code field", true)],
});

export const pageMain = defineSection({
  type: "page_main",
  name: "Page text",
  allowedIn: ["page"],
  max: 1,
  required: true,
  settings: [s.select("width", "Width", [{ value: "narrow", label: "Narrow" }, { value: "wide", label: "Wide" }], "narrow")],
});

export const policyMain = defineSection({
  type: "policy_main",
  name: "Policy text",
  allowedIn: ["policy"],
  max: 1,
  required: true,
  settings: [s.checkbox("showDate", "Show the date of the last change", true)],
});

export const notFoundMain = defineSection({
  type: "not_found_main",
  name: "Page not found",
  allowedIn: ["notFound"],
  max: 1,
  required: true,
  settings: [s.text("heading", "Heading", 80, "This page does not exist"), s.text("text", "Text", 200, "It may have moved. Search for a product or go back to the shop."), s.image("image", "Photo")],
});

/**
 * The product page of a template that does not sell clothes: the same switches, other first values, and
 * parts that fit what is sold. "specs" is the sheet of details in groups, "facts" the marks of a dish.
 */
export function productMainWith(first: Record<string, unknown>, titles: { description: string; specs?: string; facts?: string }) {
  const settings = productMain.settings.map((def) => (def.id in first ? { ...def, default: first[def.id] } : def)) as unknown as typeof productMain.settings;
  const title = (label: string) => [s.text("title", "Title", 60, label)] as const;
  const blocks = [
    { type: "description", name: "Product details", max: 1, settings: title(titles.description) },
    ...(titles.specs ? [{ type: "specs", name: "Specifications", max: 1, settings: title(titles.specs) }] : []),
    ...(titles.facts ? [{ type: "facts", name: "Diet, allergens and more", max: 1, settings: title(titles.facts) }] : []),
    ...productMain.blocks.filter((b) => ["shipping_returns", "text", "page"].includes(b.type)),
  ];
  return { ...productMain, settings, blocks, startWith: blocks.filter((b) => !["text", "page"].includes(b.type)).map((b) => ({ type: b.type })) } as unknown as typeof productMain;
}
