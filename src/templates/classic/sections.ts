import { defineSection } from "../core/define";
import { s } from "../core/settings";
import { frame, FREE, headings, noImage } from "../shared/section-parts";

/** Large offer with up to two smaller ones beside it, as a shop window. */
export const offerHero = defineSection({
  type: "offer_hero", name: "Offers", allowedIn: ["home"], max: 1,
  settings: [
    s.image("image", "Large photo", { info: "Best size: 1600 × 900 pixels." }), s.text("heading", "Heading", 80), s.text("text", "Text", 160), s.text("buttonLabel", "Button", 30), s.link("buttonLink", "Button link"),
  ],
  blocks: [{ type: "offer", name: "Small offer", max: 2, settings: [s.image("image", "Photo"), s.text("title", "Title", 60), s.text("text", "Text", 80), s.link("link", "Link")] }],
  startWith: [{ type: "offer" }, { type: "offer" }],
  isEmpty: ({ settings, blocks }) => !settings.heading && noImage(settings.image) && blocks.every((b) => !b.settings.title && noImage(b.settings.image)),
});

/** Products below MRP. Without any the section hides itself, so nobody announces deals that do not exist. */
export const deals = defineSection({
  type: "deals", name: "Deals", allowedIn: FREE, max: 2,
  settings: [...headings("Today's prices"), s.range("limit", "Number of products", 4, 12, 4), s.checkbox("showViewAll", "Link to all deals", true), ...frame("muted")],
  products: (st) => ({ source: "on_sale", limit: Number(st.limit) }),
  isEmpty: ({ products }) => products.length === 0,
});

export const budgets = defineSection({
  type: "budgets", name: "Shop by budget", allowedIn: FREE, max: 1, needs: ["catalog"],
  settings: [...headings("Shop by budget"), ...frame()],
  blocks: [{ type: "budget", name: "Amount", max: 6, settings: [s.range("amount", "Up to ₹", 100, 20000, 499, { step: 1 })] }],
  startWith: [{ type: "budget", settings: { amount: 499 } }, { type: "budget", settings: { amount: 999 } }, { type: "budget", settings: { amount: 1999 } }, { type: "budget", settings: { amount: 4999 } }],
  isEmpty: ({ blocks }) => blocks.length === 0,
});
