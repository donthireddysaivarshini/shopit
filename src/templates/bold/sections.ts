import { defineSection } from "../core/define";
import { s } from "../core/settings";
import { frame, FREE, noImage, scheme } from "../shared/section-parts";

export const campaign = defineSection({
  type: "campaign", name: "Campaign", allowedIn: FREE, max: 3,
  settings: [
    s.image("image", "Photo", { info: "Best size: 2000 × 1300 pixels." }), s.image("mobileImage", "Photo for phones"),
    s.text("heading", "Large words", 80), s.text("text", "Text", 160), s.text("buttonLabel", "Button", 30), s.link("buttonLink", "Button link"), s.text("secondLabel", "Second button", 30), s.link("secondLink", "Second button link"),
    s.range("overlayOpacity", "Darken the photo", 0, 60, 25, { step: 5, unit: "%" }),
  ],
  isEmpty: ({ settings }) => noImage(settings.image) && !settings.heading,
});

export const ticker = defineSection({
  type: "ticker", name: "Running words", allowedIn: ["home", "page", "collection", "product"], max: 3,
  settings: [s.text("text", "Words", 80), s.select("speed", "Speed", [{ value: "slow", label: "Slow" }, { value: "fast", label: "Fast" }], "slow"), scheme("accent")],
  isEmpty: ({ settings }) => !settings.text,
});

/** Before the launch it counts down and takes email addresses; after it, it sells. */
export const launch = defineSection({
  type: "launch", name: "Product launch", allowedIn: FREE, max: 2,
  settings: [s.product("product", "Product", "", { info: "Set the date and time of the launch in the product." }), s.image("image", "Photo", { info: "Empty: the first photo of the product." }), s.text("eyebrow", "Small text above", 40, "Next launch"), s.text("text", "Text", 240), ...frame("inverse", "none")],
  isEmpty: ({ settings }) => settings.product === null,
});

export const splitCampaign = defineSection({
  type: "split_campaign", name: "Two posters", allowedIn: FREE, max: 3,
  settings: [scheme()],
  blocks: [{ type: "poster", name: "Poster", max: 2, settings: [s.image("image", "Photo"), s.text("title", "Large words", 30), s.text("buttonLabel", "Button", 30, "Shop now"), s.link("link", "Link")] }],
  startWith: [{ type: "poster" }, { type: "poster" }],
  isEmpty: ({ blocks }) => blocks.every((b) => noImage(b.settings.image) && !b.settings.title),
});
