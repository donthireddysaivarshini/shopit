import { defineSection } from "../core/define";
import { s } from "../core/settings";
import { scheme } from "./section-parts";

/** Every template has its own header with only the switches it really follows. The type is the same, so a page has exactly one. */
const base = { type: "header", name: "Header", allowedIn: ["header"], max: 1, required: true } as const;
const menu = s.menu("menu", "Menu", "main-menu");
const sticky = s.checkbox("sticky", "Stay at the top while scrolling", true);
const wishlist = s.checkbox("showWishlist", "Show wishlist", true);

export const classicHeader = defineSection({ ...base, settings: [menu, sticky, wishlist, scheme()] });
export const minimalHeader = defineSection({ ...base, settings: [menu, sticky, s.checkbox("showSearch", "Show search", true), s.checkbox("showAccount", "Show account", true), wishlist, scheme()] });
export const boldHeader = defineSection({ ...base, settings: [menu, sticky, s.checkbox("showAccount", "Show account", true), wishlist, scheme("inverse")] });
export const foodHeader = defineSection({ ...base, settings: [menu, sticky, s.checkbox("showHours", "Show if you are open", true, { info: "Uses the opening hours of Food ordering." }), s.checkbox("showSearch", "Show search", true), scheme()] });
export const electronicsHeader = defineSection({ ...base, settings: [menu, sticky, s.checkbox("logoAccentDot", "Coloured dot after a text logo", true), s.checkbox("showCompare", "Show the comparison", true), wishlist, scheme("inverse")] });
