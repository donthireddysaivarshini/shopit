import type { SpecSetKey } from "@/lib/catalog/spec-sets";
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
  brand?: string;
  /** One option whose values have their own price, such as a pizza in three sizes. */
  priced?: { name: string; values: [string, number][] };
  /** Values of the ready-made fields (lib/catalog/spec-sets.ts), by key. */
  specs?: Record<string, string | number | true>;
  /** Names of choice groups of the kit. */
  choices?: string[];
  serving?: { days: number[]; from: string; to: string };
  /** Shown with a countdown until then. */
  launchInDays?: number;
};
export type StarterKit = {
  categories: { name: string; slug: string; photo: StarterPhoto; description: string }[];
  products: StarterProduct[];
  sizeChart?: { name: string; headers: string[]; rows: string[][] };
  /** Fields that belong to one category. */
  specSets?: { set: SpecSetKey; category: string }[];
  /** [name, extra price in rupees, chosen first] */
  choices?: { name: string; min: number; max: number; options: [string, number, true?][] }[];
  /** Made to order: no stock, opening hours. */
  fresh?: true;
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

const classic: StarterKit = {
  categories: [
    { name: "Kitchen", slug: "kitchen", photo: "utensils", description: "What a kitchen needs every day." },
    { name: "Tea and Table", slug: "tea-and-table", photo: "teapot-floral", description: "Pots, cups and small things for guests." },
    { name: "Home", slug: "home-decor", photo: "clock-classic", description: "Clocks, light and plants." },
    { name: "Toys", slug: "toys", photo: "toy-octopus", description: "For small hands and big shelves." },
    { name: "Bags", slug: "bags", photo: "backpack", description: "For school, work and weekends." },
    { name: "Audio", slug: "audio", photo: "headphones", description: "Music at home and on the way." },
  ],
  products: [
    { name: "Ten Piece Utensil Set", category: "kitchen", price: 1299, mrp: 1799, bestSeller: true, short: "Heat-proof heads, wooden handles.", description: "Ten tools for cooking and serving in a stand.\n\n- Soft heads that do not scratch pans\n- Wooden handles that stay cool", photos: ["utensils"], specs: { material: "Silicone and wood", dimensions: "33 cm long", care_instructions: "Wash by hand." } },
    { name: "Insulated Bottle, 750 ml", category: "kitchen", price: 899, mrp: 1199, bestSeller: true, short: "Cold for a day, warm for half a day.", description: "A steel bottle with two walls and a lid that does not leak.", photos: ["bottle-lilac"], specs: { material: "Stainless steel", dimensions: "27 x 7 cm", weight: "360 g" } },
    { name: "Floral Teapot", category: "tea-and-table", price: 1499, short: "Painted porcelain for four cups.", description: "A round porcelain pot with painted flowers and a lid that stays on while you pour.", photos: ["teapot-floral"], bestSeller: true, specs: { material: "Porcelain", dimensions: "0.9 litres", care_instructions: "Wash by hand." } },
    { name: "Green Teapot", category: "tea-and-table", price: 1249, mrp: 1499, short: "Ribbed, in a soft green.", description: "A ribbed teapot in a soft green glaze, for six cups.", photos: ["teapot-green"], specs: { material: "Stoneware", dimensions: "1.1 litres" } },
    { name: "Green Dinner Set, 12 Pieces", category: "tea-and-table", price: 3499, mrp: 4299, short: "Plates and bowls for four.", description: "Four large plates, four small plates and four bowls.", photos: ["bowls-green"], specs: { material: "Stoneware", care_instructions: "Safe in the dishwasher." } },
    { name: "Roman Wall Clock", category: "home-decor", price: 999, mrp: 1399, bestSeller: true, short: "Easy to read from across the room.", description: "A quiet clock with a wide frame and Roman numbers.", photos: ["clock-classic"], specs: { material: "Wood and glass", dimensions: "35 cm across" } },
    { name: "Tea Light Holder", category: "home-decor", price: 349, short: "Warm light for evenings and festivals.", description: "A small metal holder that throws a pattern on the wall.", photos: ["diya"], specs: { material: "Metal", dimensions: "14 cm high" } },
    { name: "Yellow Planter", category: "home-decor", price: 449, short: "Round pot with a drain hole.", description: "A round pot in a strong yellow, for small plants.", photos: ["planter-yellow"], specs: { material: "Ceramic", dimensions: "13 cm across" } },
    { name: "Plush Octopus", category: "toys", price: 799, mrp: 999, bestSeller: true, short: "Eight arms for hugs.", description: "A soft octopus with stitched eyes.", photos: ["toy-octopus"], specs: { material: "Polyester", dimensions: "40 cm", care_instructions: "Machine wash at 30 degrees." } },
    { name: "Plush Monkey", category: "toys", price: 699, short: "Likes to sit on shelves.", description: "A soft monkey that sits on its own.", photos: ["toy-monkeys"], specs: { material: "Polyester", dimensions: "30 cm" } },
    { name: "Metal Cars, Set of 3", category: "toys", price: 449, mrp: 599, short: "Small cars with rolling wheels.", description: "Three metal cars with wheels that roll.", photos: ["toy-cars"], specs: { material: "Metal and plastic", dimensions: "7 cm long" } },
    { name: "Everyday Backpack", category: "bags", price: 1999, mrp: 2799, bestSeller: true, short: "Fits a laptop up to 15 inches.", description: "Two large pockets, a padded back and a sleeve for a laptop.", photos: ["backpack"], specs: { material: "Polyester", dimensions: "45 x 30 x 16 cm", weight: "780 g" } },
    { name: "Wireless Headphones", category: "audio", price: 4999, mrp: 6499, short: "Soft cushions, folds flat.", description: "Closed headphones with soft cushions that fold flat.", photos: ["headphones"], specs: { weight: "240 g" } },
  ],
};

const minimal: StarterKit = {
  categories: [
    { name: "Table", slug: "table", photo: "plates-stone", description: "Plates, bowls and cups that go with each other." },
    { name: "Living", slug: "living", photo: "vase-ring", description: "Quiet objects for shelves and walls." },
    { name: "Seating", slug: "seating", photo: "stool-rattan", description: "Made of wood and cane." },
  ],
  products: [
    { name: "Ring Vase", category: "living", price: 2490, bestSeller: true, short: "Unglazed clay", description: "A vase with an opening in the middle. It looks finished with one branch, and without any.\n\nFormed by hand, so no two are quite the same.", photos: ["vase-ring"], specs: { material: "Unglazed clay", dimensions: "24 x 19 cm", weight: "900 g", care_instructions: "Wipe with a dry cloth." } },
    { name: "Stone Plate Set", category: "table", price: 3290, bestSeller: true, short: "Two plates and a bowl", description: "A large plate, a small plate and a bowl with a thin brown edge.", photos: ["plates-stone"], specs: { material: "Glazed stoneware", dimensions: "27, 21 and 13 cm", care_instructions: "Safe in the dishwasher." } },
    { name: "Cane Stool", category: "seating", price: 4990, bestSeller: true, short: "Woven by hand", description: "A round stool of bent cane. Light enough to carry with one hand, strong enough to stay for years.", photos: ["stool-rattan"], specs: { material: "Cane", dimensions: "42 cm high, 38 cm across", weight: "2.1 kg" } },
    { name: "Slate Clock", category: "living", price: 1890, short: "Copper hands, no ticking", description: "A dark clock with copper hands and a quiet movement.", photos: ["clock-slate"], specs: { material: "Metal", dimensions: "30 cm across" } },
    { name: "Thick Mug", category: "table", price: 690, bestSeller: true, short: "Keeps coffee warm", description: "A heavy white mug with a handle for a whole hand.", photos: ["mug-white"], specs: { material: "Stoneware", dimensions: "300 ml", care_instructions: "Safe in the dishwasher." } },
    { name: "Carved Chair", category: "seating", price: 12900, short: "Solid wood", description: "A chair of solid wood with a carved back and turned legs.", photos: ["chair-oak"], specs: { material: "Solid wood", dimensions: "88 x 42 x 45 cm", weight: "6 kg" } },
    { name: "Storage Basket", category: "living", price: 1690, short: "Willow, woven tight", description: "A deep basket for blankets, toys or papers.", photos: ["basket"], specs: { material: "Willow", dimensions: "40 x 30 x 28 cm" } },
    { name: "Rope Planter", category: "living", price: 990, short: "Jute over clay", description: "A clay pot wrapped in jute rope.", photos: ["planter-rope"], specs: { material: "Clay and jute", dimensions: "16 cm across" } },
    { name: "Glass Candle", category: "living", price: 790, short: "Burns for 30 hours", description: "Wax in a thick glass that you can use again afterwards.", photos: ["candle-glass"], specs: { material: "Wax and glass", dimensions: "9 cm high" } },
  ],
};

const bold: StarterKit = {
  categories: [
    { name: "Clothes", slug: "clothes", photo: "hoodie", description: "Heavy cotton, loose cuts." },
    { name: "Shoes", slug: "shoes", photo: "sneakers-run", description: "Made for walking a lot." },
    { name: "Gear", slug: "gear", photo: "shades-gold", description: "Boards, bags and shades." },
  ],
  products: [
    { name: "Heavy Hoodie", category: "clothes", price: 2499, mrp: 3299, bestSeller: true, short: "480 g cotton, big hood.", description: "A heavy hoodie with a double hood and ribbed cuffs.", photos: ["hoodie"], sizes: ["S", "M", "L", "XL"], specs: { material: "Cotton, 480 g", fit: "Oversized", care_instructions: "Wash cold, dry flat." } },
    { name: "Grey Runner", category: "shoes", price: 3999, bestSeller: true, short: "Light sole, bright laces.", description: "A light shoe with a thick sole and laces you can see from far.", photos: ["sneakers-run"], sizes: ["6", "7", "8", "9", "10"], soldOut: ["6"], specs: { material: "Mesh and rubber", fit: "Regular" } },
    { name: "White Low", category: "shoes", price: 3499, mrp: 3999, bestSeller: true, short: "Goes with everything.", description: "A plain white shoe with a flat sole.", photos: ["sneakers-white"], sizes: ["6", "7", "8", "9", "10"], specs: { material: "Leather and rubber", fit: "Regular" } },
    { name: "Bridge Shades", category: "gear", price: 1799, bestSeller: true, short: "Gold line, dark glass.", description: "Square glasses with a gold bar and dark lenses.", photos: ["shades-gold"], specs: { material: "Metal and acetate" } },
    { name: "Street Shades", category: "gear", price: 1299, mrp: 1599, short: "Black, light, tough.", description: "Light black glasses for every day.", photos: ["shades-black"], specs: { material: "Polycarbonate" } },
    { name: "Carry Pack", category: "gear", price: 2999, bestSeller: true, short: "Room for a day and a night.", description: "A backpack with straps for a board or a jacket.", photos: ["backpack"], specs: { material: "Coated nylon" } },
    { name: "Wall Deck", category: "gear", price: 4999, launchInDays: 12, short: "Six prints. One run.", description: "A maple deck, printed by hand. We make it once.", photos: ["boards-wall"], specs: { material: "Seven layers of maple" } },
  ],
};

const HOURS = [1, 2, 3, 4, 5, 6, 7];
const food: StarterKit = {
  fresh: true,
  categories: [
    { name: "Pizza", slug: "pizza", photo: "pizza-pepper", description: "Baked when you order." },
    { name: "Burgers", slug: "burgers", photo: "burger-paneer", description: "In a soft bun, with a sauce made here." },
    { name: "Rice and Noodles", slug: "rice-and-noodles", photo: "biryani-chicken", description: "Full plates." },
    { name: "South Indian", slug: "south-indian", photo: "dosa", description: "With sambar and two chutneys." },
    { name: "Sides", slug: "sides", photo: "fries", description: "For the middle of the table." },
    { name: "Drinks", slug: "drinks", photo: "shake-mango", description: "Cold and hot." },
    { name: "Desserts", slug: "desserts", photo: "cheesecake", description: "There is always room." },
  ],
  choices: [
    { name: "Crust", min: 1, max: 1, options: [["Classic", 0, true], ["Thin and crisp", 0], ["Cheese burst", 99], ["Whole wheat", 40]] },
    { name: "Extra toppings", min: 0, max: 5, options: [["Extra cheese", 60], ["Mushrooms", 40], ["Olives", 40], ["Jalapeños", 30], ["Paneer", 70]] },
    { name: "Make it a meal", min: 0, max: 1, options: [["With fries and lime soda", 120], ["With fries and mango shake", 170]] },
    { name: "Milk", min: 1, max: 1, options: [["Cow's milk", 0, true], ["Oat milk", 50], ["No milk", 0]] },
    { name: "Sugar", min: 1, max: 1, options: [["Normal", 0, true], ["Less", 0], ["None", 0]] },
    { name: "How spicy?", min: 1, max: 1, options: [["Mild", 0], ["Medium", 0, true], ["Hot", 0]] },
  ],
  products: [
    { name: "Garden Pizza", category: "pizza", price: 249, bestSeller: true, short: "Capsicum, olives, mushrooms and mozzarella.", description: "Capsicum, olives and mushrooms on tomato sauce and mozzarella.", photos: ["pizza-garden"], priced: { name: "Size", values: [["Regular", 249], ["Medium", 449], ["Large", 649]] }, choices: ["Crust", "Extra toppings"], specs: { dietary: "Veg", allergens: "Wheat, milk", serves: "1 to 3" } },
    { name: "Pepper Chicken Pizza", category: "pizza", price: 299, bestSeller: true, short: "Chicken, red peppers and onions.", description: "Spiced chicken with red peppers and onions.", photos: ["pizza-pepper"], priced: { name: "Size", values: [["Regular", 299], ["Medium", 529], ["Large", 749]] }, choices: ["Crust", "Extra toppings"], specs: { dietary: "Non-veg", spice: "Medium", allergens: "Wheat, milk", serves: "1 to 3" } },
    { name: "Four Cheese Pizza", category: "pizza", price: 319, short: "Nothing but cheese.", description: "Four cheeses, slowly melted.", photos: ["pizza-cheese"], priced: { name: "Size", values: [["Regular", 319], ["Medium", 549], ["Large", 779]] }, choices: ["Crust", "Extra toppings"], specs: { dietary: "Veg", allergens: "Wheat, milk", serves: "1 to 3" } },
    { name: "Paneer Burger", category: "burgers", price: 189, bestSeller: true, short: "Crisp paneer, melted cheese, salad.", description: "Crisp paneer with melted cheese and fresh salad.", photos: ["burger-paneer"], choices: ["Make it a meal"], specs: { dietary: "Veg", spice: "Mild", allergens: "Wheat, milk, sesame", serves: "1" } },
    { name: "Crispy Chicken Burger", category: "burgers", price: 219, bestSeller: true, short: "Fried chicken, pickles, mayonnaise.", description: "Crisp chicken with pickles and mayonnaise.", photos: ["burger-crispy"], choices: ["Make it a meal"], specs: { dietary: "Non-veg", allergens: "Wheat, milk, egg, sesame", serves: "1" } },
    { name: "Smoked Onion Burger", category: "burgers", price: 249, mrp: 289, short: "Grilled chicken, onions, cheese.", description: "Grilled chicken with smoked onions and cheese.", photos: ["burger-grill"], choices: ["Make it a meal"], specs: { dietary: "Non-veg", allergens: "Wheat, milk, sesame", serves: "1" } },
    { name: "Chicken Dum Biryani", category: "rice-and-noodles", price: 299, bestSeller: true, short: "Slow cooked in a closed pot.", description: "Long rice and chicken, slowly cooked in a closed pot. With raita.", photos: ["biryani-chicken"], priced: { name: "Size", values: [["Half", 299], ["Full", 499]] }, choices: ["How spicy?"], specs: { dietary: "Non-veg", allergens: "Milk, nuts", serves: "1 to 2" } },
    { name: "Egg Biryani", category: "rice-and-noodles", price: 239, short: "With two boiled eggs.", description: "Spiced rice with two boiled eggs. With raita.", photos: ["biryani-egg"], choices: ["How spicy?"], specs: { dietary: "Egg", allergens: "Egg, milk", serves: "1" } },
    { name: "Wok Noodles", category: "rice-and-noodles", price: 199, short: "Garlic, soy and spring onion.", description: "Noodles from a hot wok with garlic, soy and spring onion.", photos: ["noodles"], choices: ["How spicy?"], specs: { dietary: "Veg", allergens: "Wheat, soy", serves: "1" } },
    { name: "Masala Dosa", category: "south-indian", price: 129, bestSeller: true, short: "Potato filling, sambar, chutneys.", description: "A crisp dosa filled with spiced potatoes.", photos: ["dosa"], specs: { dietary: "Veg", spice: "Mild", allergens: "Mustard", serves: "1" } },
    { name: "Onion Uttapam", category: "south-indian", price: 139, short: "Soft inside, crisp edge.", description: "A thick dosa with onions and curry leaves.", photos: ["uttapam"], specs: { dietary: "Veg", allergens: "Mustard", serves: "1" } },
    { name: "Steamed Idli, 4 Pieces", category: "south-indian", price: 89, short: "Light breakfast.", description: "Four soft rice cakes with sambar and chutney.", photos: ["idli"], serving: { days: HOURS, from: "07:00", to: "11:30" }, specs: { dietary: "Vegan", allergens: "Mustard", serves: "1" } },
    { name: "French Fries", category: "sides", price: 119, short: "With two dips.", description: "Crisp fries with two dips.", photos: ["fries"], priced: { name: "Size", values: [["Regular", 119], ["Large", 169]] }, specs: { dietary: "Veg" } },
    { name: "Butter Naan and Curry", category: "sides", price: 229, short: "Naan with the curry of the day.", description: "Two pieces of butter naan with the vegetable curry of the day.", photos: ["naan-curry"], specs: { dietary: "Veg", allergens: "Wheat, milk", serves: "1" } },
    { name: "Mango Shake", category: "drinks", price: 149, bestSeller: true, short: "Thick, with real mango.", description: "Mango, milk and a little cream.", photos: ["shake-mango"], choices: ["Sugar"], specs: { dietary: "Veg", allergens: "Milk" } },
    { name: "Pineapple Juice", category: "drinks", price: 119, short: "Pressed when you order.", description: "Fresh pineapple, nothing else.", photos: ["juice-pineapple"], specs: { dietary: "Vegan" } },
    { name: "Café Latte", category: "drinks", price: 159, short: "Two shots, steamed milk.", description: "Two shots of espresso with steamed milk.", photos: ["latte"], choices: ["Milk", "Sugar"], specs: { dietary: "Veg", allergens: "Milk" } },
    { name: "Masala Chai", category: "drinks", price: 49, short: "Ginger and cardamom.", description: "Strong tea with ginger and cardamom.", photos: ["chai-glasses"], choices: ["Sugar"], specs: { dietary: "Veg", allergens: "Milk" } },
    { name: "Baked Cheesecake", category: "desserts", price: 189, short: "With a dark top.", description: "A slice of baked cheesecake with a caramelised top.", photos: ["cheesecake"], specs: { dietary: "Egg", allergens: "Wheat, milk, egg" } },
    { name: "Chocolate Waffle Cone", category: "desserts", price: 169, short: "Ice cream in a warm waffle.", description: "Vanilla ice cream with chocolate in a warm waffle.", photos: ["sundae"], specs: { dietary: "Veg", allergens: "Wheat, milk" } },
  ],
};

const electronics: StarterKit = {
  categories: [
    { name: "Phones", slug: "phones", photo: "phone", description: "Compare memory, camera and battery." },
    { name: "Laptops", slug: "laptops", photo: "laptop", description: "For study, work and travel." },
    { name: "Audio", slug: "audio", photo: "headphones", description: "Headphones, earphones and speakers." },
    { name: "Watches", slug: "watches", photo: "watch", description: "For sport and every day." },
    { name: "Cameras and Desk", slug: "cameras-and-desk", photo: "camera", description: "Cameras, keyboards and parts." },
  ],
  specSets: [
    { set: "phone", category: "phones" }, { set: "laptop", category: "laptops" }, { set: "audio", category: "audio" }, { set: "wearable", category: "watches" }, { set: "accessory", category: "cameras-and-desk" }, { set: "camera", category: "cameras-and-desk" },
  ],
  products: [
    { name: "Lumo One Phone", brand: "Lumo", category: "phones", price: 24999, mrp: 28999, bestSeller: true, short: "A bright screen and two days of battery.", description: "A phone with a large screen, a calm design and a battery that lasts.\n\n- Night photos without a tripod\n- Three years of updates", photos: ["phone"], priced: { name: "Storage", values: [["128 GB", 24999], ["256 GB", 27999]] }, specs: { display_size: 6.5, resolution: "2400 x 1080", processor: "8 cores", ram: "8 GB", operating_system: "Android 16", rear_camera: "50 MP with night mode", front_camera: "16 MP", battery_capacity: 5000, network: "5G", water_protection: "Splash proof", warranty: "1 year", in_the_box: "Phone, cable, short guide", model_number: "LM-1" } },
    { name: "Arden Book 14", brand: "Arden", category: "laptops", price: 58990, mrp: 64990, bestSeller: true, short: "Light, quiet, ready for a whole day.", description: "A light laptop with a sharp screen and a keyboard for long texts.", photos: ["laptop"], priced: { name: "Storage", values: [["512 GB", 58990], ["1 TB", 66990]] }, specs: { display_size: 14, resolution: "1920 x 1200", processor: "8 cores, up to 4.6 GHz", ram: "16 GB", graphics: "Built in", operating_system: "Installed, 64 bit", playtime: 12, weight: "1.3 kg", ports: "2 x USB-C, 1 x USB-A, HDMI, headphones", warranty: "1 year", in_the_box: "Laptop, charger", model_number: "AB-14" } },
    { name: "Hush Over-Ear Headphones", brand: "Norva", category: "audio", price: 6999, mrp: 8999, bestSeller: true, short: "Quiet around you, music for 40 hours.", description: "Closed headphones that take the noise away.\n\n- Soft cushions\n- Folds flat", photos: ["headphones"], specs: { audio_type: "Over-ear", noise_cancelling: true, connection: "Wireless and cable", bluetooth: "5.3", playtime: 40, water_protection: "None", warranty: "1 year", in_the_box: "Headphones, cable, bag", model_number: "NV-40" } },
    { name: "Pebble Earbuds", brand: "Norva", category: "audio", price: 2999, mrp: 3999, bestSeller: true, short: "Small case, clear calls.", description: "Small earbuds in a round case that charges them four times.", photos: ["earbuds"], specs: { audio_type: "True wireless", noise_cancelling: true, connection: "Wireless", bluetooth: "5.3", playtime: 28, water_protection: "Splash proof", warranty: "1 year", in_the_box: "Earbuds, case, three sizes of tips", model_number: "NV-P2" } },
    { name: "Studio In-Ear Monitors", brand: "Norva", category: "audio", price: 2499, short: "Clear sound, cable that comes off.", description: "In-ear monitors with a braided cable that can be changed.", photos: ["earphones"], specs: { audio_type: "In-ear", connection: "Cable", water_protection: "None", warranty: "6 months", model_number: "NV-S1" } },
    { name: "River Speaker", brand: "Kaskad", category: "audio", price: 3499, bestSeller: true, short: "Loud, light and not afraid of water.", description: "A round speaker with a loop, for the garden and the river.", photos: ["speaker-blue"], specs: { audio_type: "Speaker", connection: "Wireless", bluetooth: "5.1", playtime: 16, water_protection: "Waterproof", warranty: "2 years", model_number: "KD-R" } },
    { name: "Stride Sport Watch", brand: "Lumo", category: "watches", price: 4999, mrp: 5999, bestSeller: true, short: "GPS and a strap that breathes.", description: "A light watch that measures your way and your heart rate.", photos: ["watch"], specs: { display_size: 1.4, heart_rate: true, gps: true, playtime: 120, strap: "Silicone", water_protection: "Water resistant", warranty: "1 year", model_number: "LM-W2" } },
    { name: "Fine Watch, Boxed", brand: "Arden", category: "watches", price: 6499, short: "Slim, in a gift box.", description: "A slim watch in a gift box.", photos: ["watch-box"], specs: { display_size: 1.2, heart_rate: true, playtime: 168, strap: "Leather", water_protection: "Splash proof", warranty: "2 years", model_number: "AB-W" } },
    { name: "Traveller Camera", brand: "Kaskad", category: "cameras-and-desk", price: 52990, short: "Changeable lenses, small body.", description: "A small camera with changeable lenses and a screen that folds out.", photos: ["camera"], specs: { megapixels: 24, sensor: "APS-C", video: "4K, 30 frames", lens: "18 to 55 mm included", weight: "390 g", warranty: "2 years", in_the_box: "Camera, lens, battery, charger, strap", model_number: "KD-T1" } },
    { name: "Round-Key Keyboard", brand: "Kaskad", category: "cameras-and-desk", price: 3299, mrp: 3799, short: "Typewriter keys in pink and red.", description: "A compact wireless keyboard with round keys.", photos: ["keyboard"], specs: { fits: "Computers, tablets and phones", connection: "Wireless", material: "Aluminium and plastic", warranty: "1 year", model_number: "KD-K" } },
    { name: "Laptop Memory, 16 GB", brand: "Arden", category: "cameras-and-desk", price: 3899, short: "More room for open tabs.", description: "One module of 16 GB for laptops.", photos: ["memory"], specs: { fits: "Laptops with DDR4 memory", warranty: "3 years", model_number: "AB-M16" } },
  ],
};

const KITS: Record<string, StarterKit> = { fashion, classic, minimal, bold, food, electronics };
export const starterKitFor = (templateKey: string): StarterKit => KITS[templateKey] ?? fashion;
export const ALL_KITS = Object.values(KITS);
