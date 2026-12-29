import { Fragment, type ComponentType } from "react";
import type { RenderedSection } from "@/lib/themes/resolve";
import type { FashionGlobals } from "./manifest";
import { fashionManifest } from "./manifest";
import * as home from "./sections/home";
import { RecentlyViewed } from "./sections/recent";

type SectionProps = { section: RenderedSection; globals: FashionGlobals; preview: boolean; promises: string[]; /** The product this page is about. */ exclude?: string };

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
};

export function Sections({ sections, main, ...rest }: Omit<SectionProps, "section"> & { sections: RenderedSection[]; main?: Record<string, React.ReactNode> }) {
  return sections.map((section) => {
    if (main && section.type in main) return <Fragment key={section.id}>{main[section.type]}</Fragment>;
    if (section.empty) return <home.EmptySection key={section.id} id={section.id} name={fashionManifest.sections[section.type].name} />;
    const Component = COMPONENTS[section.type];
    return Component ? <Component key={section.id} section={section} {...rest} /> : null;
  });
}
