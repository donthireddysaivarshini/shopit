import type { TemplateManifest } from "../core/define";
import { createTemplate, section } from "../shared/build";
import * as shared from "../shared/sections";

/** The look of the reference shop with neutral words. Empty sections stay hidden until the merchant fills them. */
export const fashionManifest: TemplateManifest = createTemplate({
  key: "fashion",
  name: "Fashion",
  home: () => {
    const hero = section(shared.heroSlider);
    Object.assign(hero.blocks!["slide-1"].settings, { heading: "The new season.", subheading: "Discover our latest styles.", buttonLabel: "Shop now", buttonLink: { kind: "all_products" } });
    return [
      ["hero", hero],
      ["categories", section(shared.categoryCircles)],
      ["quote-1", section(shared.editorialQuote)],
      ["new-arrivals", section(shared.productCarousel)],
      ["story", section(shared.brandStory)],
      ["quote-2", section(shared.editorialQuote, { colorScheme: "inverse" })],
      ["best-sellers", section(shared.productCarousel, { heading: "Best sellers", collection: "handle:best-sellers", layout: "grid" })],
      ["journey", section(shared.brandTimeline)],
      ["quote-3", section(shared.editorialQuote)],
      ["customer-love", section(shared.testimonials)],
      ["promises", section(shared.trustBadges)],
      ["recent", section(shared.recentlyViewed)],
    ];
  },
  pages: () => ({
    product: { after: [["reviews", section(shared.productReviews)], ["related", section(shared.relatedProducts)], ["recent", section(shared.recentlyViewed)]] },
  }),
});
