import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { fillCheckout, signUp, storeUrl } from "./helpers";

/** The template is a finished shop: look at the demo, start with it, change it, and see the same in the shop. */
const shot = (page: Page, name: string) => page.screenshot({ path: `two-shops-screenshots/template-${name}.png`, animations: "disabled" });
const noSidewaysScroll = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
const serious = async (page: Page) => {
  const { violations } = await new AxeBuilder({ page }).exclude("iframe").withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  return violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => `${v.id}: ${v.nodes[0].target}`);
};

test("a visitor explores the fashion demo from the home page up to the last step of the checkout", async ({ page }) => {
  test.setTimeout(240_000);
  await page.goto("/");
  const card = page.locator("#templates").getByRole("link", { name: "View demo store of Fashion" });
  await card.scrollIntoViewIfNeeded();
  await expect(page.frameLocator('iframe[title="Fashion template"]').getByRole("heading", { level: 1, name: "The new season.", includeHidden: true })).toBeVisible({ timeout: 90_000 });
  await shot(page, "cards");
  await card.click();
  await expect(page).toHaveURL(storeUrl("demo-fashion"), { timeout: 40_000 });
  await expect(page.getByRole("note", { name: "Demo shop" })).toContainText("no order is placed");
  for (const heading of ["Shop by category", "New arrivals", "Cloth first", "Best sellers", "From thread to wardrobe", "Customer love"]) await expect(page.getByRole("heading", { name: heading })).toBeAttached();
  await shot(page, "demo-desktop");

  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Kurtas" }).click();
  await expect(page).toHaveURL(/\/category\/kurtas$/, { timeout: 40_000 });
  await page.getByRole("main").getByRole("link", { name: /Embroidered Festive Kurta/ }).first().click();
  await expect(page.getByRole("heading", { level: 1, name: "Embroidered Festive Kurta" })).toBeVisible({ timeout: 40_000 });
  const choose = (value: RegExp) => page.getByRole("radio", { name: value }).locator("..").click();
  await choose(/^Olive/);
  await expect(page.getByRole("radio", { name: /^XL/ })).toHaveAccessibleName(/changes your other choice/);
  await choose(/^M(\s|$)/);
  await shot(page, "demo-product");
  await page.getByRole("main").getByRole("button", { name: "Add to bag" }).first().click();
  // The bag opens at the side: change it there, close it with the keyboard, and the page is as before.
  const bag = page.getByRole("dialog", { name: "Your bag" });
  await expect(bag.getByRole("link", { name: "Embroidered Festive Kurta" })).toBeVisible({ timeout: 25_000 });
  await bag.getByRole("button", { name: /^One more of/ }).click();
  await expect(bag.locator("output")).toHaveText("2", { timeout: 20_000 });
  await bag.getByRole("button", { name: /^One less of/ }).click();
  await expect(bag.locator("output")).toHaveText("1", { timeout: 20_000 });
  expect(await serious(page)).toEqual([]);
  await shot(page, "bag-at-the-side");
  await page.keyboard.press("Escape");
  await expect(bag).toBeHidden();
  await expect(page.getByRole("link", { name: "Bag, 1 item" })).toBeVisible({ timeout: 25_000 });
  await page.goto(storeUrl("demo-fashion", "/checkout"));
  await fillCheckout(page, "Curious Visitor");
  await page.getByRole("button", { name: /^(Place|Pay)/ }).click();
  await expect(page.getByText(/This is a demo shop, so no order was placed/)).toBeVisible({ timeout: 30_000 });

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(storeUrl("demo-fashion"));
  await expect(page.getByRole("heading", { level: 1, name: "The new season." })).toBeVisible();
  await noSidewaysScroll(page);
  await shot(page, "demo-phone");
});

test("a merchant starts with it, changes the look, and the shop shows exactly that", async ({ page, browser }) => {
  test.setTimeout(300_000);
  const run = Date.now();
  await signUp(page, { name: "Ready Merchant", email: `e2e_ready_${run}@test.local`, password: "Password123!" });
  await page.goto("/dashboard/stores/new?template=fashion");
  await page.fill("#name", "Neel House");
  await page.fill("#subdomain", `e2e-ready-${run}`);
  await page.getByRole("button", { name: "Create store" }).click();
  await page.waitForURL(/\/dashboard\/stores\/(?!new)[^/]+$/, { timeout: 60_000 });
  const storeId = page.url().split("/dashboard/stores/")[1].split("/")[0];

  await page.goto(`/dashboard/stores/${storeId}/onboarding?step=2`);
  const preview = page.frameLocator('iframe[title="Preview of your store"]');
  const shop = preview.locator('[data-template="fashion"]');
  await expect(preview.getByRole("heading", { level: 1, name: "The new season." })).toBeVisible({ timeout: 90_000 });
  await expect(preview.getByRole("link", { name: "Neel House, home" }).first()).toBeAttached();
  const code = (label: string) => page.getByLabel(label, { exact: true }).locator("xpath=following-sibling::input");
  await code("Primary colour").fill("#1f3d7a");
  await expect(shop).toHaveCSS("--c-primary", "#1f3d7a", { timeout: 2000 });
  await code("Secondary colour").fill("#ff9f1c");
  await page.getByLabel("Font of headings").selectOption("cormorant-garamond");
  await page.getByLabel("Shape of buttons").selectOption("pill");
  await page.getByLabel("Headline").fill("Blue for every day");
  await expect(page.getByRole("status", { name: "Design" })).toContainText(/^Saved/, { timeout: 20_000 });
  await expect(preview.getByRole("heading", { level: 1, name: "Blue for every day" })).toBeVisible({ timeout: 25_000 });
  expect(await serious(page)).toEqual([]);
  await shot(page, "wizard");

  // Another step and back: nothing is lost.
  await page.getByRole("button", { name: "3. Products" }).click();
  await page.getByRole("button", { name: "2. Brand" }).click();
  await expect(page.getByLabel("Headline")).toHaveValue("Blue for every day");

  // "Preview storefront" is the same page with the same look.
  const style = () => ["--c-primary", "--c-primary-text", "--c-accent", "--r-button", "--font-heading"] as const;
  const read = (frame: typeof shop) => frame.evaluate((el, names) => names.map((n) => getComputedStyle(el).getPropertyValue(n)), [...style()]);
  const inWizard = await read(shop);
  const full = await (await browser.newContext({ storageState: await page.context().storageState() })).newPage();
  await full.goto(`/preview/${storeId}`);
  await expect(full.getByRole("heading", { level: 1, name: "Blue for every day" })).toBeVisible({ timeout: 40_000 });
  expect(await read(full.locator('[data-template="fashion"]'))).toEqual(inWizard);
  expect(inWizard.slice(0, 3)).toEqual(["#1f3d7a", "#ffffff", "#ff9f1c"]);
  await shot(full, "preview");
});

test("sizes and colours are simple, also on a phone", async ({ page }) => {
  test.setTimeout(240_000);
  const run = Date.now();
  await signUp(page, { name: "Simple Merchant", email: `e2e_simple_${run}@test.local`, password: "Password123!" });
  await page.goto("/dashboard/stores/new?template=fashion");
  await page.fill("#name", "Simple Shop");
  await page.fill("#subdomain", `e2e-simple-${run}`);
  await page.getByLabel(/Start with sample products/).uncheck();
  await page.getByRole("button", { name: "Create store" }).click();
  await page.waitForURL(/\/dashboard\/stores\/(?!new)[^/]+$/, { timeout: 40_000 });
  const storeId = page.url().split("/dashboard/stores/")[1].split("/")[0];

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/dashboard/stores/${storeId}/products/new`);
  await page.getByLabel("Product name").fill("Linen Kurta");
  await page.getByLabel("Description", { exact: true }).fill("Light linen.");
  await page.getByLabel("Selling price (₹)").fill("1200");
  await page.getByRole("button", { name: "+ Size" }).click();
  await page.getByRole("button", { name: "Add S, M, L, XL", exact: true }).click();
  await page.getByRole("button", { name: "Remove XL from Size" }).click();
  await page.getByRole("button", { name: "+ Colour" }).click();
  await page.getByRole("button", { name: "Add Maroon" }).click();
  await page.getByRole("button", { name: "Add White" }).click();
  await page.getByRole("button", { name: "Change Maroon" }).click();
  await expect(page.getByLabel("Colour shown for Maroon")).toHaveValue("#6d1a2d");
  const many = page.getByRole("group", { name: "Change many at once" });
  await many.getByLabel("Stock").fill("6");
  await many.getByRole("button", { name: "Set" }).click();
  await many.getByLabel("Change").selectOption({ label: "only White (Colour)" });
  await many.getByLabel("Price (₹)").fill("1350");
  await many.getByRole("button", { name: "Set" }).click();
  await page.getByLabel("Stock of M / Maroon").fill("0");
  await page.getByRole("checkbox", { name: "Sell L / White" }).uncheck();
  await noSidewaysScroll(page);
  expect(await serious(page)).toEqual([]);
  await page.getByRole("region", { name: "Price and stock of each choice" }).scrollIntoViewIfNeeded();
  await shot(page, "sizes-phone");

  // A wrong field in a closed part opens that part.
  await page.getByText("Tax and delivery").click();
  await page.getByLabel("HSN code").fill("12");
  await page.getByText("Tax and delivery").click();
  await page.getByRole("button", { name: "Add product" }).click();
  await expect(page.getByLabel("HSN code")).toBeVisible();
  await page.getByLabel("HSN code").fill("6204");
  await page.getByRole("button", { name: "Add product" }).click();
  await page.waitForURL(`**/dashboard/stores/${storeId}/products`, { timeout: 40_000 });

  await page.goto(`/preview/${storeId}/products/linen-kurta`);
  await expect(page.getByRole("heading", { level: 1, name: "Linen Kurta" })).toBeVisible({ timeout: 40_000 });
  const pick = (value: RegExp) => page.getByRole("radio", { name: value }).locator("..").click();
  await pick(/^White/);
  await pick(/^S/);
  await expect(page.getByText("₹1,350").first()).toBeVisible();
  await pick(/^Maroon/);
  await expect(page.getByText("₹1,200").first()).toBeVisible();
  await expect(page.getByRole("radio", { name: /^M\b/ })).toHaveAccessibleName(/changes your other choice/);
  await noSidewaysScroll(page);
});
