import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { signUp, storeUrl } from "./helpers";

/** Phase 6, milestone B: a merchant changes the shop without a developer (TC-03 to TC-06, TC-08, TC-11, AC-EDIT-01, 03, 04). */
async function newFashionStore(page: Page, ts: number) {
  await signUp(page, { name: "Editor Merchant", email: `e2e_editor_${ts}@test.local`, password: "Password123!" });
  await page.goto("/dashboard/stores/new");
  await page.fill("#name", "Kora Studio");
  await page.fill("#subdomain", `e2e-editor-${ts}`);
  await page.getByText("Fashion", { exact: true }).first().click();
  await page.getByLabel(/Start with sample products/).uncheck();
  await page.getByRole("button", { name: "Create store" }).click();
  await page.waitForURL(/\/dashboard\/stores\/(?!new$)[^/]+$/, { timeout: 25_000 });
  return page.url().split("/dashboard/stores/")[1].split("/")[0];
}
const saved = (page: Page) => expect(page.getByRole("banner").getByRole("status").or(page.locator("header [role=status]")).first()).toHaveText("Saved", { timeout: 20_000 });

test("change, preview, publish, go back, and share a private link", async ({ page, browser }) => {
  test.setTimeout(240_000);
  page.on("dialog", (dialog) => void dialog.accept()); // also the question about unsaved changes
  const ts = Date.now();
  const storeId = await newFashionStore(page, ts);
  await page.goto(`/dashboard/stores/${storeId}/customize`);
  const preview = page.frameLocator('iframe[title="Preview of your store"]');
  const sections = page.getByRole("navigation", { name: "Sections" });
  const settings = page.getByRole("complementary", { name: "Settings" });
  await expect(preview.getByRole("heading", { name: "The new season." })).toBeVisible({ timeout: 60_000 });

  // "Computer" is the layout for computers, made smaller, not the phone layout in a narrow window.
  const width = () => preview.locator("html").evaluate((e) => e.ownerDocument.defaultView!.innerWidth);
  expect(await width()).toBeGreaterThanOrEqual(1280);
  await expect(preview.getByRole("navigation", { name: "Main" })).toBeVisible();
  await expect(preview.getByText(/^Preview with unpublished changes/)).toBeHidden();
  await page.getByRole("button", { name: "Phone" }).click();
  await expect.poll(width).toBe(390);
  await page.getByRole("button", { name: "Computer" }).click();
  await expect.poll(width).toBeGreaterThanOrEqual(1280);

  // A text: saved by itself, then visible in the preview.
  await sections.getByRole("button", { name: "Hero slider", exact: true }).click();
  await settings.getByRole("button", { name: /^Slide/ }).click();
  await settings.getByLabel("Heading").fill("Dyed in small vats");
  await saved(page);
  await expect(preview.getByRole("heading", { name: "Dyed in small vats" })).toBeVisible({ timeout: 25_000 });

  // A colour: at once, without asking the server.
  await sections.getByRole("button", { name: "Colours" }).click();
  await page.route("**/customize**", (route) => (route.request().method() === "POST" ? new Promise(() => undefined) : route.continue()));
  await settings.getByLabel("Main colour", { exact: true }).locator("xpath=following-sibling::input").fill("#1f3d7a");
  await expect(preview.locator('[data-template="fashion"]')).toHaveCSS("--c-primary", "#1f3d7a", { timeout: 1000 });
  await page.unroute("**/customize**", undefined);
  await page.reload();
  await expect(preview.getByRole("heading", { name: "Dyed in small vats" })).toBeVisible({ timeout: 60_000 });

  // Add, move, hide and undo with the keyboard only.
  await sections.getByRole("button", { name: "+ Add section" }).first().focus();
  await page.keyboard.press("Enter");
  await page.getByRole("dialog", { name: "Add a section" }).getByRole("button", { name: "Text", exact: true }).press("Enter");
  await settings.getByLabel("Heading").fill("Made to order");
  await saved(page);
  await expect(preview.getByRole("heading", { name: "Made to order" })).toBeVisible({ timeout: 25_000 });
  const text = sections.getByRole("listitem").filter({ hasText: "Text: Made to order" });
  await text.getByRole("button", { name: /^Hide/ }).press("Enter");
  await saved(page);
  await expect(preview.getByRole("heading", { name: "Made to order" })).toHaveCount(0, { timeout: 25_000 });
  await page.getByRole("button", { name: "Undo" }).click();
  await saved(page);
  await expect(preview.getByRole("heading", { name: "Made to order" })).toBeVisible({ timeout: 25_000 });

  // A click in the preview opens the settings of that section.
  // The whole slide is a link: the first click selects and does not leave the page.
  await preview.getByRole("link", { name: "Shop now" }).click();
  await expect(settings.getByRole("heading", { name: "Hero slider" })).toBeVisible();
  await expect(preview.getByRole("heading", { name: "Dyed in small vats" })).toBeVisible();

  // A private link for a person without an account; the store itself is not open yet.
  await page.getByLabel("More", { exact: true }).selectOption("share");
  await page.getByRole("button", { name: "Create link" }).click();
  const link = await page.getByLabel("Private link").inputValue({ timeout: 20_000 });
  const friend = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
  expect((await friend.goto(storeUrl(`e2e-editor-${ts}`)))?.status()).toBe(404);
  await friend.goto(link);
  await expect(friend.getByRole("heading", { name: "Dyed in small vats" })).toBeVisible({ timeout: 40_000 });
  expect(friend.url()).not.toContain("preview=");
  await page.getByRole("button", { name: "End all shared links" }).click();
  await expect(page.getByText("All links you shared so far have ended.")).toBeVisible({ timeout: 20_000 });
  expect((await friend.reload())?.status()).toBe(404);
  await page.keyboard.press("Escape");

  // Publish, change, go back to the first version.
  await page.getByRole("button", { name: "Publish", exact: true }).click();
  await page.getByRole("button", { name: "Publish now" }).click();
  await expect(page.getByText(/Published\. Shoppers see/)).toBeVisible({ timeout: 25_000 });
  await page.getByLabel("More", { exact: true }).selectOption("versions");
  await page.getByRole("button", { name: /^Go back to/ }).first().click();
  await expect(page.getByText(/earlier design is in your draft/)).toBeVisible({ timeout: 25_000 });
  await expect(preview.getByRole("heading", { name: "The new season." })).toBeVisible({ timeout: 25_000 });

  const { violations } = await new AxeBuilder({ page }).exclude("iframe").withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  expect(violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => `${v.id}: ${v.nodes[0].target}`)).toEqual([]);
});

test("two people get a choice, and the editor works on a phone", async ({ page, context }) => {
  test.setTimeout(200_000);
  const ts = Date.now();
  const storeId = await newFashionStore(page, ts);
  const second = await context.newPage();
  for (const p of [page, second]) {
    await p.goto(`/dashboard/stores/${storeId}/customize`);
    await expect(p.getByRole("navigation", { name: "Sections" })).toBeVisible({ timeout: 60_000 });
  }
  const change = async (p: Page, words: string) => {
    await p.getByRole("navigation", { name: "Sections" }).getByRole("button", { name: "Hero slider", exact: true }).click();
    await p.getByRole("complementary", { name: "Settings" }).getByRole("button", { name: /^Slide/ }).click();
    await p.getByRole("complementary", { name: "Settings" }).getByLabel("Heading").fill(words);
  };
  await change(page, "From the first");
  await saved(page);
  await change(second, "From the second");
  await expect(second.getByText(/Somebody else changed the design/)).toBeVisible({ timeout: 20_000 });
  await second.getByRole("button", { name: "Keep mine, replace theirs" }).click();
  await saved(second);
  await expect(second.frameLocator("iframe").getByRole("heading", { name: "From the second" })).toBeVisible({ timeout: 30_000 });

  await second.setViewportSize({ width: 360, height: 740 });
  await expect(second.getByRole("complementary", { name: "Settings" })).toBeVisible();
  await second.getByRole("button", { name: "All sections" }).click();
  await expect(second.getByRole("navigation", { name: "Sections" })).toBeVisible();
  await second.getByRole("button", { name: "Preview", exact: true }).click();
  await expect(second.locator('iframe[title="Preview of your store"]')).toBeVisible();
  expect(await second.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
});

test("a menu and a page made in the dashboard appear in the shop", async ({ page }) => {
  test.setTimeout(150_000);
  const storeId = await newFashionStore(page, Date.now());
  await page.goto(`/dashboard/stores/${storeId}/pages/new`);
  await page.getByLabel("Title", { exact: true }).fill("Our dyers");
  await page.getByLabel("Text", { exact: true }).fill("## Who we are\n\nWe work with **indigo**.");
  await expect(page.getByRole("region", { name: "Result" }).getByRole("heading", { name: "Who we are" })).toBeVisible();
  await page.getByLabel("Add to a menu").selectOption({ label: "Main menu" });
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Our dyers" })).toBeVisible({ timeout: 25_000 });

  await page.goto(`/dashboard/stores/${storeId}/navigation`);
  const menu = page.getByRole("region", { name: "Main menu" });
  await menu.getByLabel("Opens").selectOption("ALL_PRODUCTS");
  await menu.getByLabel("Name in the menu").fill("Everything");
  await menu.getByRole("button", { name: "Add link" }).click();
  await expect(menu.getByRole("button", { name: "Edit Everything" })).toBeVisible({ timeout: 20_000 });
  await menu.getByRole("button", { name: "Move Everything up" }).click();
  await expect(menu.getByRole("listitem").first()).toContainText("Everything", { timeout: 20_000 });

  await page.goto(`/preview/${storeId}`);
  const nav = page.getByRole("navigation", { name: "Main" });
  await expect(nav.getByRole("link")).toHaveText(["Everything", "Our dyers"], { timeout: 40_000 });
  await nav.getByRole("link", { name: "Our dyers" }).click();
  await expect(page.locator("strong", { hasText: "indigo" })).toBeVisible({ timeout: 25_000 });
});
