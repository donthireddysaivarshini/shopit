import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { fillCheckout, signUp, storeUrl } from "./helpers";

/** The five templates besides Fashion, as visitors and as a restaurant owner. Pictures go to the artifacts of the run. */
const shot = (page: Page, name: string) => page.screenshot({ path: `two-shops-screenshots/six-${name}.png`, animations: "disabled", fullPage: true });
const main = (page: Page) => page.getByRole("main");

async function healthy(page: Page, name: string) {
  // Judged as it stands, not while it fades in; and once the new page has its title.
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(page).toHaveTitle(/\S/);
  const { violations } = await new AxeBuilder({ page }).exclude("iframe").withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  expect(violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => `${name} ${v.id}: ${v.nodes[0].target} ${v.nodes[0].failureSummary?.slice(0, 160)}`)).toEqual([]);
  await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
}
async function onPhone(page: Page, key: string, paths: string[]) {
  await page.setViewportSize({ width: 390, height: 844 });
  for (const [i, path] of paths.entries()) {
    await page.goto(storeUrl(`demo-${key}`, path));
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), `${key}${path}`).toBeLessThanOrEqual(0);
    await shot(page, `${key}-phone-${i}`);
  }
}
async function demoCheckout(page: Page, key: string) {
  await page.goto(storeUrl(`demo-${key}`, "/checkout"));
  await expect(page.getByRole("heading", { name: "Checkout" })).toBeVisible({ timeout: 40_000 });
}

test("classic: departments, offers, filters beside the products, and one click into the cart", async ({ page }) => {
  test.setTimeout(240_000);
  await page.goto(storeUrl("demo-classic"));
  await expect(page.locator('[data-template="classic"]')).toBeVisible({ timeout: 40_000 });
  await healthy(page, "classic home");
  await shot(page, "classic-home");
  await page.getByRole("link", { name: "Up to ₹499" }).click();
  await expect(page).toHaveURL(/max=499/, { timeout: 40_000 });
  await expect(main(page).getByRole("heading", { level: 3, name: "Tea Light Holder" })).toBeVisible();
  await expect(main(page).getByRole("heading", { level: 3, name: "Everyday Backpack" })).toHaveCount(0);
  await page.goto(storeUrl("demo-classic", "/category/toys"));
  await healthy(page, "classic list");
  await main(page).getByRole("button", { name: "Add to cart: Plush Octopus" }).click();
  await expect(page.getByRole("link", { name: /^Cart\s*1\s*item$/ })).toBeVisible({ timeout: 25_000 });
  await page.goto(storeUrl("demo-classic", "/products/floral-teapot"));
  await expect(main(page).getByRole("heading", { name: "Details" })).toBeVisible();
  await expect(main(page).getByRole("rowheader", { name: "Material" })).toBeVisible();
  await healthy(page, "classic product");
  await shot(page, "classic-product");
  await demoCheckout(page, "classic");
  await fillCheckout(page, "Curious Visitor");
  await page.getByRole("button", { name: /^(Place|Pay)/ }).click();
  await expect(page.getByText(/This is a demo shop, so no order was placed/)).toBeVisible({ timeout: 30_000 });
  await onPhone(page, "classic", ["/", "/category/toys", "/products/floral-teapot"]);
});

test("minimal: large photos, words beside them, and a calm way to the bag", async ({ page }) => {
  test.setTimeout(240_000);
  await page.goto(storeUrl("demo-minimal"));
  await expect(page.getByRole("heading", { level: 1, name: "Made to stay" })).toBeVisible({ timeout: 40_000 });
  await healthy(page, "minimal home");
  await shot(page, "minimal-home");
  await main(page).getByRole("link", { name: /^Look closer/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Ring Vase" })).toBeVisible({ timeout: 40_000 });
  await healthy(page, "minimal product");
  await shot(page, "minimal-product");
  await main(page).getByRole("button", { name: "Add to bag" }).first().click();
  await expect(page.getByRole("banner").getByRole("link", { name: "Bag (1)" })).toBeVisible({ timeout: 25_000 });
  await page.goto(storeUrl("demo-minimal", "/category/table"));
  await healthy(page, "minimal list");
  await onPhone(page, "minimal", ["/", "/category/table", "/products/ring-vase"]);
});

test("bold: a campaign, and a launch that counts down and takes no order yet", async ({ page }) => {
  test.setTimeout(240_000);
  await page.goto(storeUrl("demo-bold"));
  await expect(page.getByRole("heading", { level: 1, name: "Move loud" })).toBeVisible({ timeout: 40_000 });
  await expect(page.getByRole("timer").first()).toContainText(/\d\d\s*days/, { timeout: 20_000 });
  await healthy(page, "bold home");
  await shot(page, "bold-home");
  await main(page).getByLabel("Get one email when it starts").fill("fan@example.com");
  await main(page).getByRole("button", { name: "Tell me" }).click();
  await expect(page.getByText(/demo shop, so your address was not saved/)).toBeVisible({ timeout: 20_000 });
  await main(page).getByRole("link", { name: /^See all photos/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Wall Deck" })).toBeVisible({ timeout: 40_000 });
  await expect(main(page).getByRole("button", { name: /Add to bag|Buy now/ })).toHaveCount(0);
  await healthy(page, "bold launch");
  await page.goto(storeUrl("demo-bold", "/products/grey-runner"));
  await main(page).getByRole("radio", { name: /^8/ }).locator("..").click();
  await main(page).getByRole("button", { name: "Add to bag" }).first().click();
  await expect(page.getByRole("link", { name: "Bag, 1 item" })).toBeVisible({ timeout: 25_000 });
  await healthy(page, "bold product");
  await shot(page, "bold-product");
  await onPhone(page, "bold", ["/", "/category/shoes", "/products/grey-runner"]);
});

test("food: a pizza the way I like it, twice, for pickup", async ({ page }) => {
  test.setTimeout(240_000);
  await page.goto(storeUrl("demo-food"));
  await expect(page.getByRole("heading", { level: 1, name: "Hungry? We are cooking." })).toBeVisible({ timeout: 40_000 });
  await healthy(page, "food home");
  await shot(page, "food-home");
  const menu = page.locator("#menu");
  await expect(menu.getByRole("heading", { name: "Chicken Dum Biryani" })).toBeVisible();
  await menu.getByLabel("Veg only").check();
  await expect(menu.getByRole("heading", { name: "Chicken Dum Biryani" })).toBeHidden();
  await expect(menu.getByRole("heading", { name: "Garden Pizza" })).toBeVisible();

  await page.goto(storeUrl("demo-food", "/products/garden-pizza"));
  await healthy(page, "food dish");
  await main(page).getByRole("radio", { name: "Large" }).locator("..").click();
  await main(page).getByRole("radio", { name: /Cheese burst/ }).check();
  await main(page).getByRole("checkbox", { name: /Olives/ }).check();
  await main(page).getByRole("checkbox", { name: /Paneer/ }).check();
  await main(page).getByLabel(/A wish for the kitchen/).fill("no onions");
  await shot(page, "food-dish");
  await main(page).getByRole("button", { name: "Add to order, ₹858" }).first().click();
  await expect(page.getByRole("link", { name: /^Your order\s*1\s*item$/ })).toBeVisible({ timeout: 25_000 });
  await main(page).getByRole("checkbox", { name: /Olives/ }).uncheck();
  await main(page).getByRole("button", { name: "Add to order, ₹818" }).first().click();
  await expect(page.getByRole("link", { name: /^Your order\s*2\s*items$/ })).toBeVisible({ timeout: 25_000 });
  await page.goto(storeUrl("demo-food", "/cart"));
  await expect(main(page).getByText("Large, Cheese burst, Olives, Paneer")).toBeVisible();
  await expect(main(page).getByText("Large, Cheese burst, Paneer", { exact: true })).toBeVisible();
  await expect(main(page).getByText("“no onions”")).toHaveCount(2);
  await demoCheckout(page, "food");
  await page.getByRole("radio", { name: "Pickup" }).check();
  await expect(page.getByText(/Collect at 1 Example Street/)).toBeVisible();
  await expect(page.getByLabel("Pincode", { exact: true })).toHaveCount(0);
  expect(await page.getByLabel("When?").locator("option").count()).toBeGreaterThan(5);
  await healthy(page, "food checkout");
  await shot(page, "food-checkout");
  await onPhone(page, "food", ["/", "/category/pizza", "/products/garden-pizza", "/cart"]);
});

test("electronics: filter by memory, compare side by side, read the sheet", async ({ page }) => {
  test.setTimeout(240_000);
  await page.goto(storeUrl("demo-electronics"));
  await expect(page.getByRole("heading", { level: 1, name: "Tech that fits your day" })).toBeVisible({ timeout: 40_000 });
  await healthy(page, "electronics home");
  await shot(page, "electronics-home");
  await page.goto(storeUrl("demo-electronics", "/products?cf_ram=16%20gb"));
  await expect(main(page).getByRole("heading", { level: 3 })).toHaveText(["Arden Book 14"]);
  await page.goto(storeUrl("demo-electronics", "/category/audio"));
  await healthy(page, "electronics list");
  for (const name of ["Hush Over-Ear Headphones", "Pebble Earbuds"]) await main(page).getByRole("checkbox", { name: `Compare ${name}` }).check();
  await page.getByRole("region", { name: "Products to compare" }).getByRole("link", { name: "Compare 2 products" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Compare products" })).toBeVisible({ timeout: 40_000 });
  await expect(main(page).getByRole("row", { name: /Battery life 40 hours 28 hours/ })).toBeVisible();
  await healthy(page, "compare");
  await shot(page, "electronics-compare");
  await page.goto(storeUrl("demo-electronics", "/products/lumo-one-phone"));
  await main(page).getByRole("radio", { name: "256 GB" }).locator("..").click();
  await expect(main(page).getByText("₹27,999").first()).toBeVisible();
  await expect(main(page).getByRole("table", { name: "Camera" })).toContainText("50 MP with night mode");
  await healthy(page, "electronics product");
  await shot(page, "electronics-product");
  await onPhone(page, "electronics", ["/", "/category/audio", "/products/lumo-one-phone", "/compare"]);
});

test("a restaurant owner starts with a finished menu, adds a choice, opens the kitchen and changes the look", async ({ page }) => {
  test.setTimeout(300_000);
  const ts = Date.now();
  await signUp(page, { name: "Oven Owner", email: `oven-${ts}@test.local`, password: "Oven-Owner-123" });
  await page.goto("/dashboard/stores/new?template=food");
  await page.fill("#name", `Oven ${ts}`);
  await page.fill("#subdomain", `e2e-oven-${ts}`);
  await page.getByRole("button", { name: "Create store" }).click();
  await page.waitForURL(/\/dashboard\/stores\/(?!new)[^/]+/, { timeout: 90_000 });
  const base = page.url().split("/dashboard/stores/")[1].split("/")[0];

  await page.goto(`/dashboard/stores/${base}/menu`);
  await expect(page.getByRole("heading", { name: "Pizza" })).toBeVisible({ timeout: 40_000 });
  await page.getByRole("checkbox", { name: "Sold out today for Garden Pizza" }).check();
  await expect(page.getByRole("checkbox", { name: "Sold out today for Garden Pizza" })).toBeChecked({ timeout: 20_000 });
  await shot(page, "food-menu-manager");

  await page.getByRole("navigation", { name: "Menu" }).getByRole("link", { name: "Choices and extras" }).click();
  await page.getByRole("button", { name: "Add extras (toppings)" }).click({ timeout: 40_000 });
  await page.getByLabel("What does the customer choose?").fill("Dips");
  await page.getByLabel("Name of option 1").fill("Garlic dip");
  await page.getByLabel("Extra price of Garlic dip in rupees").fill("25");
  await page.getByRole("checkbox", { name: "French Fries" }).check();
  await page.getByRole("button", { name: "Save choice" }).click();
  await expect(page.getByRole("heading", { name: /^Dips.*in 1 dish/ })).toBeVisible({ timeout: 30_000 });

  await page.getByRole("navigation", { name: "Menu" }).getByRole("link", { name: "Ordering" }).click();
  await page.getByLabel("Minutes to prepare an order").fill("45", { timeout: 40_000 });
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Saved.", { exact: true })).toBeVisible({ timeout: 20_000 });
  await page.goto(`/dashboard/stores/${base}/kitchen`);
  await page.getByRole("button", { name: "Pause new orders" }).click({ timeout: 40_000 });
  await expect(page.getByText("Paused", { exact: true })).toBeVisible({ timeout: 20_000 });
  await page.getByRole("button", { name: "Take orders again" }).click();

  // The dish shows the new choice, and the setup wizard changes the first thing guests see.
  await page.goto(`/preview/${base}/products/french-fries`);
  await expect(main(page).getByRole("checkbox", { name: /Garlic dip/ })).toBeVisible({ timeout: 60_000 });
  await page.goto(`/dashboard/stores/${base}/onboarding?step=2`);
  await page.getByLabel("Headline").fill("Straight from the oven", { timeout: 40_000 });
  await expect(page.frameLocator('iframe[title="Preview of your store"]').getByRole("heading", { level: 1, name: "Straight from the oven" })).toBeVisible({ timeout: 60_000 });
});
