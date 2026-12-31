import { defineSection } from "../core/define";
import { s } from "../core/settings";
import { frame, FREE, noImage } from "../shared/section-parts";

export const foodHero = defineSection({
  type: "food_hero", name: "Welcome", allowedIn: ["home"], max: 1, needs: ["ordering"],
  settings: [
    s.image("image", "Photo", { info: "Best size: 1400 × 1200 pixels." }), s.text("heading", "Heading", 80), s.text("text", "Text", 200), s.text("buttonLabel", "Button", 30, "See the menu"), { ...s.link("buttonLink", "Button link"), info: "Empty: the menu on this page." },
    s.checkbox("showStatus", "Show if you are open, and how orders are received", true, { info: "Uses the settings of Food ordering." }), ...frame("muted", "none"),
  ],
  isEmpty: ({ settings }) => noImage(settings.image) && !settings.heading,
});

export const menuCard = defineSection({
  type: "menu_card", name: "Menu", allowedIn: FREE, max: 1, needs: ["menu"],
  settings: [
    s.text("heading", "Heading", 80, "Menu"), s.checkbox("showNavigation", "Categories stay visible while scrolling", true), s.checkbox("showDescriptions", "Show the text of a category", true),
    s.checkbox("showDietFilter", "Shoppers can show only vegetarian dishes", true, { info: "Shown when dishes are marked as veg and non-veg." }), ...frame(),
  ],
  isEmpty: ({ data }) => !data.menu?.length,
});

export const visitUs = defineSection({
  type: "visit_us", name: "Find us", allowedIn: FREE, max: 1, needs: ["ordering"],
  settings: [s.text("heading", "Heading", 80, "Find us"), s.textarea("text", "Text", 300), s.image("image", "Photo"), s.checkbox("showHours", "Show the opening hours", true), s.checkbox("showMap", "Link to the map", true), ...frame("muted")],
  isEmpty: ({ data, settings }) => !data.ordering?.address && !settings.text,
});
