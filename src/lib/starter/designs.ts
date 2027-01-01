import type { SectionInstance, ThemeDocument } from "@/templates/core/define";
import { getManifest } from "@/templates/registry";
import { newSection } from "@/templates/core/document";
import type { StarterPhoto } from "./photos";

/**
 * The first design of each template: pictures, words and links to records of this very store. Nothing here
 * claims anything about a real business; what only a demo may say is in `demoWords`.
 */
export type DesignTools = {
  image: (name: StarterPhoto, alt: string) => { mediaId: string; alt: string };
  category: (slug: string) => { kind: "category"; id: string } | null;
  product: (name: string) => string;
};
type Settings = Record<string, unknown>;
type Design = { photos: StarterPhoto[]; draw: (document: ThemeDocument, t: DesignTools) => void };

const set = (section: SectionInstance, settings: Settings) => void Object.assign(section.settings, settings);
/** Fills the blocks of a section, in their order; more than there are get added. */
function fill(section: SectionInstance, type: string, values: Settings[]) {
  const first = Object.values(section.blocks ?? {}).find((b) => b.type === type)!;
  const others = Object.entries(section.blocks ?? {}).filter(([, b]) => b.type !== type);
  const own = values.map((v, i) => [`${type}-${i + 1}`, { ...structuredClone(first), settings: { ...first.settings, ...v } }] as const);
  section.blocks = Object.fromEntries([...own, ...others]);
  section.blockOrder = [...own, ...others].map(([id]) => id);
}
const announce = (d: ThemeDocument, text: string) => set(d.groups.header.sections.announcement.blocks!["message-1"] as SectionInstance, { text });
const tagline = (d: ThemeDocument, text: string) => set(Object.values(d.groups.footer.sections.footer.blocks!).find((b) => b.type === "brand") as SectionInstance, { tagline: text });
const all = { kind: "all_products" };

export const DESIGNS: Record<string, Design> = {
  fashion: {
    photos: ["hero-wide", "hero-tall", "hero2-wide", "hero2-tall", "loom"],
    draw(d, { image, category }) {
      Object.assign(d.settings.colors, { primary: "#3b1a26", primaryText: "#ffffff", accent: "#e0a93b", accentText: "#1f1208", background: "#fffdfa", surface: "#f6efe6", border: "#e6dccd", text: "#1f1417", mutedText: "#66565a" });
      Object.assign(d.settings.layout, { afterAdd: "drawer" });
      const { sections: home } = d.templates.home;
      const slides = home.hero;
      const first = slides.blocks!["slide-1"];
      const second = structuredClone(first);
      Object.assign(first.settings, { desktopImage: image("hero-wide", "Folded sarees in five colours"), mobileImage: image("hero-tall", "Burgundy skirt with a woven border"), heading: "The new season.", subheading: "Sarees, kurtas and festive pieces, chosen one by one.", buttonLabel: "Shop now", buttonLink: { kind: "all_products" }, overlayOpacity: 35 });
      Object.assign(second.settings, { desktopImage: image("hero2-wide", "Twisted dupattas in bright colours"), mobileImage: image("hero2-tall", "Twisted dupattas in bright colours"), heading: "Colour goes with everything", subheading: "Dupattas for plain days.", buttonLabel: "See dupattas", buttonLink: category("dupattas") ?? { kind: "all_products" }, overlayOpacity: 40 });
      slides.blocks = { "slide-1": first, "slide-2": second };
      slides.blockOrder = ["slide-1", "slide-2"];
      set(home.categories, { desktopColumns: "4" });
      set(home["quote-1"], { quote: "Rooted in craft. Worn every day." });
      set(home["quote-2"], { quote: "Every piece has its own hand." });
      Object.assign(home.story.settings, { eyebrow: "Our idea", heading: "Cloth first", image: image("loom", "A handloom with threads in many colours"), buttonLabel: "See all products", buttonLink: { kind: "all_products" } });
      Object.assign(Object.values(home.story.blocks!)[0].settings, { quote: "A good piece of clothing starts long before the needle.", label: "What we look for", text: "We look at the cloth, the colour and the finish, in that order. What feels right in the hand is what gets worn again and again." });
      announce(d, "Free delivery above {free_shipping_threshold}");
      tagline(d, "Clothes with a hand in them.");
    },
  },
  classic: {
    photos: ["tea-table", "backpack", "toy-octopus"],
    draw(d, { image, category }) {
      const { sections: home } = d.templates.home;
      set(home.hero, { image: image("tea-table", "Teapot and cup on a wooden table"), heading: "Good things for the home", text: "Tea, table and everything around it.", buttonLabel: "Shop tea and table", buttonLink: category("tea-and-table") ?? all });
      fill(home.hero, "offer", [
        { image: image("backpack", ""), title: "Ready to go", text: "Bags for school and work", link: category("bags") },
        { image: image("toy-octopus", ""), title: "Gifts for children", text: "Soft, small and fun", link: category("toys") },
      ]);
      announce(d, "Free delivery above {free_shipping_threshold}");
      tagline(d, "Everyday things, fairly priced.");
    },
  },
  minimal: {
    photos: ["plates-stone", "vase-ring", "bowls-green", "clock-slate", "planter-rope"],
    draw(d, { image, product }) {
      const { sections: home } = d.templates.home;
      set(home.hero, { image: image("plates-stone", "Bowl and plates in pale stoneware"), heading: "Made to stay", text: "A small collection for the table and the rooms around it. We add a piece only when it earns its place.", buttonLabel: "See everything" });
      set(home.story, { product: product("Ring Vase"), image: image("vase-ring", "Clay vase with an opening in the middle"), eyebrow: "One object", heading: "A vase that needs no flowers", text: "It begins as a coil of clay and ends as a circle. The opening in the middle makes the wall behind it part of the piece.\n\nOne branch is enough. None is fine, too.", buttonLabel: "Look closer" });
      set(home.quote, { quote: "Fewer things. Better ones." });
      fill(home.pair, "picture", [
        { image: image("bowls-green", "Green bowls and plates"), caption: "Glaze that runs a little differently on every piece." },
        { image: image("clock-slate", "Dark wall clock with copper hands"), caption: "A clock you see and do not hear." },
      ]);
      set(home.text, { image: image("planter-rope", "Plant in a pot wrapped in rope"), imageSide: "right", heading: "Materials first", text: "Clay, cane, wood and glass. Each product page says what a piece is made of, how large it is and how to care for it.", buttonLabel: "All products", buttonLink: all });
      tagline(d, "Objects for daily use.");
    },
  },
  bold: {
    photos: ["skater-wide", "skater-tall", "hoop", "boards-wall", "sneakers-run", "hoodie"],
    draw(d, { image, category, product }) {
      const { sections: home } = d.templates.home;
      set(home.hero, { image: image("skater-wide", "Skater in the air above a ramp"), mobileImage: image("skater-tall", "Skater in the air above a ramp"), heading: "Move loud", text: "Heavy cotton, thick soles, no small talk.", buttonLabel: "Shop the drop", buttonLink: all, secondLabel: "Shoes", secondLink: category("shoes") });
      set(home.ticker, { text: "New drop is live" });
      set(home.launch, { product: product("Wall Deck"), image: image("boards-wall", "Printed boards on a dark wall"), eyebrow: "Next launch", text: "Printed by hand, made once. When they are gone, they are gone." });
      fill(home.posters, "poster", [
        { image: image("sneakers-run", ""), title: "Feet first", buttonLabel: "Shop shoes", link: category("shoes") },
        { image: image("hoop", ""), title: "Bring gear", buttonLabel: "Shop gear", link: category("gear") },
      ]);
      set(home.story, { image: image("hoodie", "Green hoodie from behind"), heading: "Built heavy", text: "Thick cotton, double seams, room to move. We would rather make one thing well than ten things fast.", buttonLabel: "Shop clothes", buttonLink: category("clothes") ?? all });
      set(home.newsletter, { text: "One email per launch. That is all." });
      announce(d, "Free delivery above {free_shipping_threshold}");
      tagline(d, "Wear the loud one.");
    },
  },
  food: {
    photos: ["food-table"],
    draw(d, { image }) {
      const { sections: home } = d.templates.home;
      set(home.hero, { image: image("food-table", "Two pizzas on a table"), heading: "Hungry? We are cooking.", text: "Pizza, burgers, biryani and dosa. Order the way you like it, with your own extras." });
      set(home.visit, { text: "Come by, or let us come to you." });
      announce(d, "Free delivery above {free_shipping_threshold}");
      tagline(d, "Cooked when you order.");
    },
  },
  electronics: {
    photos: ["desk-flat", "desk-flat-tall"],
    draw(d, { image, category, product }) {
      const { sections: home } = d.templates.home;
      fill(home.hero, "slide", [{ desktopImage: image("desk-flat", "Phone, watch and earbuds on a wooden desk"), mobileImage: image("desk-flat-tall", "Phone and glasses on a wooden desk"), heading: "Tech that fits your day", subheading: "Compare the facts, then choose.", buttonLabel: "Shop phones", buttonLink: category("phones") ?? all, overlayOpacity: 45 }]);
      set(home.spotlight, { product: product("Hush Over-Ear Headphones"), eyebrow: "In detail", heading: "Quiet, for 40 hours" });
      set(home.compare, { heading: "Which ones fit your ears?", subheading: "Three ways to listen, side by side.", products: ["Hush Over-Ear Headphones", "Pebble Earbuds", "River Speaker"].map(product).filter(Boolean) });
      announce(d, "Free delivery above {free_shipping_threshold}");
      tagline(d, "Electronics, simply explained.");
    },
  },
};

const quotesOf = (list: [string, string][]) => list.map(([quote, location]) => ({ quote, name: "Example customer", location }));
/** Words that would be untrue in a real shop, so only the demo has them. */
export function demoWords(templateKey: string, d: ThemeDocument): void {
  const { sections: home } = d.templates.home;
  const fresh = (type: string) => newSection(getManifest(templateKey)!.sections[type]);
  if (templateKey === "fashion") {
    set(home.journey, { eyebrow: "Example timeline", heading: "From thread to wardrobe" });
    home.journey.blocks ??= fresh("brand_timeline").blocks;
    fill(home.journey, "stage", [["The thread", "Yarn is dyed in small lots."], ["The loom", "Weavers set the pattern, thread by thread."], ["The needle", "Borders and yokes are finished by hand."], ["Your wardrobe", "Packed, checked and sent to you."]].map(([title, text]) => ({ title, text })));
    fill(home["customer-love"], "testimonial", quotesOf([["The colour is even better than in the photo.", "Hyderabad"], ["Fits well, and the size guide was right.", "Pune"], ["I wore it to two weddings already.", "Kochi"]]));
  }
  if (templateKey === "food") fill(home.quotes, "testimonial", quotesOf([["Still hot when it arrived, and they remembered: no onions.", "Banjara Hills"], ["The cheese burst crust is worth every rupee.", "Madhapur"], ["We order the biryani every Sunday.", "Kondapur"]]));
}
