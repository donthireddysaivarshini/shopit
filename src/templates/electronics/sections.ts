import { defineSection } from "../core/define";
import { s } from "../core/settings";
import { frame, FREE, headings } from "../shared/section-parts";

export const spotlight = defineSection({
  type: "spotlight", name: "Product in detail", allowedIn: FREE, max: 3,
  settings: [
    s.product("product", "Product"), s.image("image", "Photo", { info: "Empty: the first photo of the product." }), s.text("eyebrow", "Small text above", 60), s.text("heading", "Heading", 80, "", { info: "Empty: the name of the product." }), s.text("text", "Text", 240),
    s.select("imageSide", "Photo on the", [{ value: "left", label: "Left" }, { value: "right", label: "Right" }], "right"), s.text("buttonLabel", "Button", 30, "See details"), ...frame("inverse", "large"),
  ],
  isEmpty: ({ settings }) => settings.product === null,
});

export const brandRow = defineSection({
  type: "brand_row", name: "Brands", allowedIn: FREE, max: 1, needs: ["brands"],
  settings: [...headings("Shop by brand"), s.range("limit", "Number of brands", 4, 24, 12), ...frame()],
  isEmpty: ({ data }) => !data.brands?.length,
});

export const compareTable = defineSection({
  type: "compare_table", name: "Compare products", allowedIn: FREE, max: 2,
  settings: [...headings("Which one fits you?"), s.productList("products", "Products", 4, { info: "Choose 2 to 4. Rows come from the details you marked as important." }), ...frame()],
  isEmpty: ({ settings }) => settings.products.length < 2,
});
