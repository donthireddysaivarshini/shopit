import { Fragment, type ComponentType } from "react";
import type { RenderedSection } from "@/lib/themes/resolve";
import type { ThemeGlobals } from "./globals";
import type { SectionOf } from "../core/define";
import { getManifest } from "../registry";
import * as bold from "../bold/parts";
import * as classic from "../classic/parts";
import * as electronics from "../electronics/parts";
import * as food from "../food/parts";
import * as minimal from "../minimal/parts";
import { openingSection } from "./opening";
import * as home from "./sections/home";
import { RecentlyViewed } from "./sections/recent";

type Common = { globals: ThemeGlobals; preview: boolean; promises: string[]; /** The product this page is about. */ exclude?: string; /** This section carries the main heading of the page. */ leading?: boolean };
export type SectionProps<D> = Common & { section: SectionOf<D> };

/** Which component draws which section. Main parts of pages are drawn by their page. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- each component declares the settings of its own section
const COMPONENTS: Record<string, ComponentType<any>> = {
  hero_slider: home.HeroSlider,
  category_circles: home.CategoryCircles,
  editorial_quote: home.EditorialQuote,
  product_carousel: home.ProductCarousel,
  featured_collection_grid: home.FeaturedCollectionGrid,
  brand_story: home.BrandStory,
  brand_timeline: home.BrandTimeline,
  testimonials: home.Testimonials,
  collection_tiles: home.CollectionTiles,
  promo_banner: home.PromoBanner,
  image_with_text: home.ImageWithText,
  why_choose_us: home.WhyChooseUs,
  trust_badges: home.TrustBadges,
  video: home.VideoSection,
  rich_text: home.RichTextSection,
  newsletter: home.Newsletter,
  recently_viewed: RecentlyViewed,
  offer_hero: classic.OfferHero, deals: classic.Deals, budgets: classic.Budgets,
  lead_image: minimal.LeadImage, object_story: minimal.ObjectStory, image_pair: minimal.ImagePair,
  campaign: bold.Campaign, ticker: bold.Ticker, launch: bold.Launch, split_campaign: bold.SplitCampaign,
  food_hero: food.FoodHero, menu_card: food.MenuCard, visit_us: food.VisitUs,
  spotlight: electronics.Spotlight, brand_row: electronics.BrandRow, compare_table: electronics.CompareTable,
};

export function Sections({ sections, main, ...rest }: Common & { sections: RenderedSection[]; main?: Record<string, React.ReactNode> }) {
  const leading = openingSection(sections)?.id;
  return sections.map((section) => {
    if (main && section.type in main) return <Fragment key={section.id}>{main[section.type]}</Fragment>;
    if (section.empty) return <home.EmptySection key={section.id} id={section.id} name={getManifest(rest.globals.design ?? "fashion")!.sections[section.type].name} />;
    const Component = COMPONENTS[section.type];
    return Component ? <Component key={section.id} section={section} leading={section.id === leading} {...rest} /> : null;
  });
}
