import type { StarterPhoto } from "./photos";

/**
 * What a new store starts with, so that a template opens as a finished shop. The merchant replaces it step
 * by step; the sample products are marked as samples and have to be removed before the shop opens.
 * The texts make no claim about a real business.
 */
export type StarterProduct = {
  name: string;
  category: string;
  price: number;
  mrp?: number;
  description: string;
  short: string;
  photos: StarterPhoto[];
  bestSeller?: true;
  tags?: string;
  fabric?: string;
  care?: string;
  /** Colours with their photo, in the order shown. */
  colours?: { name: string; hex: string; photo: StarterPhoto }[];
  sizes?: string[];
  /** Combinations that show how "sold out" looks, as "Colour/Size". */
  soldOut?: string[];
};
export type StarterKit = {
  categories: { name: string; slug: string; photo: StarterPhoto; description: string }[];
  products: StarterProduct[];
  sizeChart?: { name: string; headers: string[]; rows: string[][] };
};

const SIZES = ["S", "M", "L", "XL"];

const fashion: StarterKit = {
  categories: [
    { name: "Sarees", slug: "sarees", photo: "sarees-row", description: "Printed, woven and tie-dyed drapes for every day and for celebrations." },
    { name: "Kurtas", slug: "kurtas", photo: "kurta-mustard", description: "Embroidered and printed kurtas, easy to wear." },
    { name: "Dupattas", slug: "dupattas", photo: "dupatta-bundle", description: "One piece that changes the whole look." },
    { name: "Accessories", slug: "accessories", photo: "potli", description: "Small things that finish the outfit." },
  ],
  sizeChart: {
    name: "Women's sizes",
    headers: ["Size", "Bust (in)", "Waist (in)", "Hip (in)"],
    rows: [["S", "36", "30", "38"], ["M", "38", "32", "40"], ["L", "40", "34", "42"], ["XL", "42", "36", "44"]],
  },
  products: [
    {
      name: "Embroidered Festive Kurta", category: "kurtas", price: 2499, mrp: 3299, bestSeller: true, tags: "festive, embroidered", fabric: "Satin with thread work", care: "Dry clean only.\nStore folded in a cotton bag.",
      short: "Long kurta with a fully embroidered yoke.", description: "A long, straight kurta with a densely embroidered yoke and sleeves.\n\n- Three-quarter sleeves\n- Side slits for easy movement\n- Falls below the knee",
      photos: [], sizes: SIZES, soldOut: ["Plum/S", "Olive/XL"],
      colours: [{ name: "Mustard", hex: "#c8892b", photo: "kurta-mustard" }, { name: "Olive", hex: "#7c8c4a", photo: "kurta-olive" }, { name: "Plum", hex: "#4a2530", photo: "kurta-plum" }],
    },
    {
      name: "Floral Print Kurta with Dupatta", category: "kurtas", price: 1899, mrp: 2499, bestSeller: true, tags: "cotton, daily wear", fabric: "Cotton", care: "Machine wash cold.\nDry in shade.",
      short: "Cream cotton kurta with a mustard dupatta.", description: "A light cotton kurta with a leafy print, sold together with a mustard dupatta.\n\n- Full sleeves\n- Round neck with tie-up\n- Dupatta included", photos: ["kurta-print"], sizes: SIZES,
    },
    {
      name: "Burgundy Festive Lehenga Skirt", category: "kurtas", price: 3999, mrp: 4999, tags: "festive, wedding", fabric: "Silk blend with zari border", care: "Dry clean only.",
      short: "Flared skirt with a wide woven border.", description: "A flared skirt with panels and a wide woven border. Pair it with a plain blouse and a dupatta.\n\n- Drawstring waist\n- Lined", photos: ["skirt-burgundy"], sizes: ["S", "M", "L"], soldOut: ["S"],
    },
    {
      name: "Rani Pink Bandhani Saree", category: "sarees", price: 3499, mrp: 4299, bestSeller: true, tags: "bandhani, festive", fabric: "Georgette with zari border", care: "Dry clean only.",
      short: "Tie-dyed saree with a gold border.", description: "A rich pink saree with a tie-dyed pattern and a gold border.\n\n- Length 5.5 m, with blouse piece\n- Light and easy to drape", photos: ["saree-rani-border", "saree-rani"],
    },
    {
      name: "Indigo Lines Saree", category: "sarees", price: 2999, bestSeller: true, tags: "daily wear, silk", fabric: "Art silk", care: "Hand wash cold, separately.",
      short: "Two shades of indigo with a woven texture.", description: "Deep and pale indigo side by side, with fine lines that catch the light.\n\n- Length 5.5 m, with blouse piece", photos: ["saree-indigo"],
    },
    {
      name: "Sky Block Print Saree", category: "sarees", price: 2199, mrp: 2799, tags: "cotton, block print", fabric: "Cotton", care: "Hand wash cold.\nDry in shade.",
      short: "White to blue, with a printed border.", description: "A soft cotton saree that fades from white to blue, with flowers along the border.\n\n- Length 5.5 m", photos: ["saree-sky"],
    },
    {
      name: "Leaf Print Saree", category: "sarees", price: 2799, tags: "printed", fabric: "Crepe", care: "Hand wash cold.",
      short: "Fresh green with fine gold leaves.", description: "Fine gold leaves on a fresh green ground.\n\n- Length 5.5 m, with blouse piece", photos: ["saree-leaf"],
    },
    {
      name: "Garden Border Saree", category: "sarees", price: 3299, mrp: 3999, tags: "printed, festive", fabric: "Silk blend", care: "Dry clean only.",
      short: "Bold flowers and a paisley border.", description: "Large flowers on red, framed by a paisley border in blue.\n\n- Length 5.5 m, with blouse piece", photos: ["saree-floral", "saree-crimson"],
    },
    {
      name: "Paisley Dupatta", category: "dupattas", price: 1299, tags: "printed", fabric: "Viscose", care: "Hand wash cold.",
      short: "Coral to turquoise, with large paisleys.", description: "A wide dupatta that runs from coral to turquoise.\n\n- 2.4 m long", photos: ["dupatta-paisley"],
    },
    {
      name: "Crushed Cotton Dupatta", category: "dupattas", price: 599, mrp: 799, bestSeller: true, tags: "cotton, daily wear", fabric: "Crushed cotton", care: "Wash separately.\nTwist to dry and keep the folds.",
      short: "Plain, bright and goes with everything.", description: "A plain crushed dupatta for every day.\n\n- 2.25 m long\n- Colours as in the picture", photos: ["dupatta-bundle"],
    },
    {
      name: "Embroidered Potli Bag", category: "accessories", price: 799, tags: "festive, gift", fabric: "Velvet with beads", care: "Wipe with a dry cloth.",
      short: "Small drawstring bag with bead handles.", description: "A small bag for phone and keys, with a drawstring and a beaded handle.", photos: ["potli"],
    },
    {
      name: "Red Bangle Set", category: "accessories", price: 499, mrp: 699, tags: "festive, gift", care: "Keep dry.",
      short: "Stack of bangles with stone work.", description: "A stack of red bangles with gold details.", photos: ["bangles"], sizes: ["2.4", "2.6", "2.8"],
    },
  ],
};

const food: StarterKit = {
  categories: [
    { name: "Coffee", slug: "coffee", photo: "coffee-dark", description: "Whole beans, light to dark." },
    { name: "Tea", slug: "tea", photo: "chai-saffron", description: "Blends for a slow cup." },
    { name: "Bakes", slug: "bakes", photo: "cookies-jam", description: "Something to go with it." },
  ],
  products: [
    { name: "Dark Roast Beans", category: "coffee", price: 549, mrp: 649, bestSeller: true, short: "Full and chocolatey.", description: "A dark roast with notes of cocoa. Good for espresso and filter.", photos: ["coffee-dark"], sizes: ["250 g", "500 g", "1 kg"] },
    { name: "Unroasted Beans", category: "coffee", price: 449, short: "For roasting at home.", description: "Beans for people who like to roast their own.", photos: ["coffee-green"], sizes: ["500 g", "1 kg"] },
    { name: "Saffron Chai Mix", category: "tea", price: 399, mrp: 499, bestSeller: true, short: "Black tea, spices and saffron.", description: "Black tea with cardamom, ginger and a little saffron. Add hot milk.", photos: ["chai-saffron"] },
    { name: "Sesame Cookies", category: "bakes", price: 249, bestSeller: true, short: "Crisp, not too sweet.", description: "Crisp cookies covered with roasted sesame.", photos: ["cookies-sesame"] },
    { name: "Jam Thumbprint Cookies", category: "bakes", price: 299, short: "Butter cookies with berry jam.", description: "Butter cookies filled with berry jam.", photos: ["cookies-jam"] },
    { name: "Crumble Cookies", category: "bakes", price: 229, short: "Soft inside.", description: "Golden cookies, soft inside.", photos: ["cookies-crumble"] },
  ],
};

const electronics: StarterKit = {
  categories: [
    { name: "Audio", slug: "audio", photo: "headphones", description: "Headphones and earphones." },
    { name: "Wearables", slug: "wearables", photo: "watch", description: "Watches for sport and every day." },
    { name: "Desk", slug: "desk", photo: "keyboard", description: "Make the desk nicer." },
  ],
  products: [
    { name: "Over-Ear Wireless Headphones", category: "audio", price: 4999, mrp: 6999, bestSeller: true, short: "Soft cushions, long battery life.", description: "Closed headphones with soft cushions.\n\n- Wireless and with cable\n- Folds flat", photos: ["headphones"] },
    { name: "Wired In-Ear Monitors", category: "audio", price: 2499, bestSeller: true, short: "Clear sound, detachable cable.", description: "In-ear monitors with a detachable braided cable.", photos: ["earphones"] },
    { name: "Fitness Watch", category: "wearables", price: 3999, mrp: 5499, bestSeller: true, short: "Light, with a breathable strap.", description: "A light watch with a breathable strap.", photos: ["watch"] },
    { name: "Everyday Watch, Boxed", category: "wearables", price: 4499, short: "Ready to give.", description: "A slim watch in a gift box.", photos: ["watch-box"] },
    { name: "Round-Key Keyboard", category: "desk", price: 3299, mrp: 3799, short: "Typewriter keys in pink and red.", description: "A compact wireless keyboard with round keys.", photos: ["keyboard"] },
  ],
};

export const starterKitFor = (templateKey: string): StarterKit => (templateKey === "food" ? food : templateKey === "electronics" ? electronics : fashion);
export const ALL_KITS = [fashion, food, electronics];

/** Main and second colour, headline and text of the templates that are not made of sections. */
export const STARTER_LOOKS: Record<string, { primaryColor: string; secondaryColor: string; heroHeadline: string; heroSubtext: string }> = {
  classic: { primaryColor: "#7a2036", secondaryColor: "#292524", heroHeadline: "Made to be worn often", heroSubtext: "Sarees, kurtas and small finishing touches." },
  minimal: { primaryColor: "#1f3d3a", secondaryColor: "#111827", heroHeadline: "Few pieces, well chosen", heroSubtext: "Quiet colours and good cloth." },
  bold: { primaryColor: "#f97316", secondaryColor: "#000000", heroHeadline: "Wear the loud one", heroSubtext: "Colour, print and shine." },
  food: { primaryColor: "#7c3f12", secondaryColor: "#292524", heroHeadline: "Good mornings start here", heroSubtext: "Coffee, tea and something to go with it." },
  electronics: { primaryColor: "#0ea5e9", secondaryColor: "#0f172a", heroHeadline: "Sound, time and touch", heroSubtext: "Everyday electronics, simply explained." },
};
