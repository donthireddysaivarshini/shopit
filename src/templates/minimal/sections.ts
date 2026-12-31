import { defineSection } from "../core/define";
import { s } from "../core/settings";
import { frame, FREE, noImage } from "../shared/section-parts";

const side = s.select("imageSide", "Photo on the", [{ value: "left", label: "Left" }, { value: "right", label: "Right" }], "left");

/** One large photo; the words stand below it, never on it. */
export const leadImage = defineSection({
  type: "lead_image", name: "Opening photo", allowedIn: FREE, max: 2,
  settings: [
    s.image("image", "Photo", { info: "Best size: 2000 × 1200 pixels." }), s.image("mobileImage", "Photo for phones"),
    s.text("heading", "Heading", 80), s.text("text", "Text", 300), s.text("buttonLabel", "Link", 30), s.link("buttonLink", "Goes to"), ...frame("default", "none"),
  ],
  isEmpty: ({ settings }) => noImage(settings.image) && !settings.heading,
});

export const objectStory = defineSection({
  type: "object_story", name: "One product, told", allowedIn: FREE, max: 4,
  settings: [s.product("product", "Product"), s.image("image", "Photo", { info: "Empty: the first photo of the product." }), side, s.text("eyebrow", "Small text above", 60), s.text("heading", "Heading", 80, "", { info: "Empty: the name of the product." }), s.richtext("text", "Text", 1200), s.text("buttonLabel", "Link", 30, "See it"), ...frame("default", "large")],
  isEmpty: ({ settings }) => settings.product === null,
});

export const imagePair = defineSection({
  type: "image_pair", name: "Two photos", allowedIn: FREE, max: 4,
  settings: [side, ...frame("default", "large")],
  blocks: [{ type: "picture", name: "Photo", max: 2, settings: [s.image("image", "Photo"), s.text("caption", "Words below", 160), s.link("link", "Link")] }],
  startWith: [{ type: "picture" }, { type: "picture" }],
  isEmpty: ({ blocks }) => blocks.every((b) => noImage(b.settings.image)),
});
