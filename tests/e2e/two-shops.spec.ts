import { execFileSync } from "node:child_process";
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { storeUrl } from "./helpers";

/**
 * Milestone A, the checkpoint after Phase 5: two independent shops with one template
 * (AC-TPL-01, AC-TPL-04, AC-PLP-01, AC-PDP-01, AC-PDP-03, AC-SEARCH-02, FT-05 to FT-08).
 * Screenshots are kept by CI as "two-shops-screenshots".
 */
type Shop = { subdomain: string; name: string; storeId: string };
let one: Shop;
let two: Shop;

test.describe.configure({ mode: "serial" });
test.beforeAll(() => {
  test.setTimeout(120_000);
  const out = execFileSync(process.execPath, ["node_modules/tsx/dist/cli.mjs", "tests/e2e/fixtures/shops.ts", String(Date.now())], { encoding: "utf8" });
  ({ one, two } = JSON.parse(out.trim().split("\n").at(-1)!));
});

const VIEWS = [["desktop", 1440, 900], ["phone", 390, 844]] as const;

/** Loads lazy photos and leaves out movement, so a picture shows the finished page. */
async function picture(page: Page, name: string) {
  await page.evaluate(async () => {
    for (let y = 0; y < document.body.scrollHeight; y += 500) {
      window.scrollTo(0, y);
      await new Promise((r) => setTimeout(r, 60));
    }
    window.scrollTo(0, 0);
    await Promise.all([...document.images].filter((i) => !i.complete).map((i) => new Promise((r) => ((i.onload = r), (i.onerror = r), setTimeout(r, 4000)))));
  });
  await page.screenshot({ path: `two-shops-screenshots/${name}.png`, fullPage: true, animations: "disabled" });
}

async function noSeriousProblems(page: Page, where: string) {
  const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  const bad = violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => `${v.id}: ${v.nodes.slice(0, 3).map((n) => n.target.join(" ")).join(" | ")}`);
  expect(bad, where).toEqual([]);
}

for (const [view, width, height] of VIEWS) {
  test(`both shops on a ${view}: different look, own content, accessible`, async ({ browser }) => {
    test.setTimeout(240_000);
    const page = await (await browser.newContext({ viewport: { width, height }, reducedMotion: "reduce", hasTouch: view === "phone" })).newPage();
    const looks: string[] = [];
    for (const [shop, other, product, category] of [
      [one, two, "leheriya-silk-saree", "sarees"],
      [two, one, "canvas-overshirt", "shirts"],
    ] as const) {
      for (const [name, path] of [["home", "/"], ["category", `/category/${category}`], ["product", `/products/${product}`], ["search", "/search?q=cotton"], ["page", "/pages/about"], ["cart", "/cart"]]) {
        const res = await page.goto(storeUrl(shop.subdomain, path), { timeout: 60_000 });
        expect(res?.status(), path).toBe(200);
        await expect(page.getByRole("contentinfo")).toContainText(`Sold by ${shop.name} Private Limited`, { timeout: 25_000 });
        await expect(page.locator("h1")).toHaveCount(1);
        expect(await page.content(), `${shop.name} ${path}`).not.toContain(other.name);
        // Nothing sticks out of the screen.
        expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), path).toBeLessThanOrEqual(0);
        await picture(page, `${shop.name.split(" ")[0].toLowerCase()}-${view}-${name}`);
        await noSeriousProblems(page, `${shop.name} ${view} ${path}`);
        if (name === "home") {
          looks.push(await page.locator('[data-template="fashion"]').evaluate((el) => {
            const css = getComputedStyle(el);
            return ["--c-primary", "--c-accent", "--c-bg", "--font-heading", "--r-corner", "--r-button"].map((v) => css.getPropertyValue(v)).join("|") + [...el.querySelectorAll("[data-section]")].map((x) => x.getAttribute("data-section")).join();
          }));
        }
      }
      expect((await page.goto(storeUrl(shop.subdomain, "/no-such-page")))?.status()).toBe(404);
      await expect(page.getByRole("heading", { name: "This page does not exist" })).toBeVisible();
    }
    const [a, b] = looks.map((l) => l.split("|"));
    a.slice(0, -1).forEach((value, i) => expect(value).not.toBe(b[i]));
    await page.context().close();
  });
}

test("filters, sorting and more products work and the address keeps them", async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto(storeUrl(one.subdomain, "/products"));
  await expect(page.getByText("6 products", { exact: true })).toBeVisible({ timeout: 25_000 });
  await page.getByRole("button", { name: /^Filter/ }).click();
  const filters = page.getByRole("dialog", { name: "Filters" });
  await filters.getByRole("checkbox", { name: /Maroon/ }).check();
  await filters.getByRole("button", { name: "Show products" }).click();
  await expect(page).toHaveURL(/\?color=maroon$/);
  await expect(page.getByText("4 products", { exact: true })).toBeVisible({ timeout: 20_000 });
  await page.getByLabel("Sort by").selectOption("price-asc");
  await expect(page).toHaveURL(/color=maroon&sort=price-asc/);
  const prices = () => page.locator("#product-list li").allTextContents();
  await expect(page.locator("#product-list li").first()).toContainText("Block Print Kurta", { timeout: 20_000 });
  const before = await prices();
  await page.reload();
  await expect.poll(prices, { timeout: 20_000 }).toEqual(before);
  await page.getByRole("link", { name: "Remove filter Maroon" }).click();
  await expect(page.getByText("6 products", { exact: true })).toBeVisible({ timeout: 20_000 });
  await page.goto(storeUrl(one.subdomain, "/products?min=90000"));
  await expect(page.getByText("No products match your filters.")).toBeVisible();
});

test("a shopper chooses colour and size, and cannot choose what is sold out", async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto(storeUrl(two.subdomain, "/products/canvas-overshirt"));
  const main = page.getByRole("main");
  await expect(page.getByRole("heading", { level: 1, name: "Canvas Overshirt" })).toBeVisible({ timeout: 25_000 });
  const choose = (size: RegExp) => main.getByRole("radio", { name: size }).locator("..").click();
  await main.getByRole("button", { name: "Add to bag" }).first().click();
  await expect(main.getByRole("alert")).toHaveText("Please select a size");

  await expect(main.getByRole("img", { name: /in Slate/ }).first()).toBeVisible();
  await choose(/^L/);
  await main.getByTitle("Sand").click();
  await expect(main.getByRole("img", { name: /in Sand/ }).first()).toBeVisible();
  // L is sold out in Sand: the new colour cleared it instead of leaving something nobody can buy.
  await expect(main.getByRole("radio", { name: /^L/ })).not.toBeChecked();
  await choose(/^M/);
  await expect(main.getByText("Only 3 left")).toBeVisible();
  await main.getByRole("button", { name: "One more" }).click();
  await main.getByRole("button", { name: "Add to bag" }).first().click();
  await expect(page.getByRole("status").filter({ hasText: "Added to bag" })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole("link", { name: "Bag, 2 items" })).toBeVisible({ timeout: 20_000 });

  await main.getByRole("button", { name: "Size guide" }).click();
  await expect(page.getByRole("dialog", { name: "Size guide" })).toContainText("Chest (in)");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog", { name: "Size guide" })).toBeHidden();

  await page.goto(storeUrl(two.subdomain, "/products/work-trouser"));
  await expect(page.getByRole("region", { name: "Continue shopping" })).toContainText("Canvas Overshirt", { timeout: 25_000 });
});

test("search suggestions work with the keyboard; the phone menu opens and closes", async ({ page, browser }) => {
  test.setTimeout(120_000);
  await page.goto(storeUrl(one.subdomain));
  const box = page.getByRole("combobox", { name: "Search products" });
  await box.pressSequentially("silk sare", { delay: 30 });
  await expect(page.getByRole("option", { name: /Leheriya Silk Saree/ })).toBeVisible({ timeout: 25_000 });
  await box.press("ArrowDown");
  await box.press("Enter");
  await expect(page).toHaveURL(/\/(category|products)\//, { timeout: 25_000 });

  const phone = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
  await phone.goto(storeUrl(one.subdomain));
  await phone.waitForLoadState("networkidle"); // the button works once the page is ready
  await phone.getByRole("button", { name: "Open menu" }).click();
  const menu = phone.getByRole("dialog", { name: "Menu" });
  await expect(menu.getByRole("link", { name: "Kurtas" })).toBeVisible();
  await phone.keyboard.press("Escape");
  await expect(menu).toBeHidden();
  await phone.getByRole("button", { name: "Open menu" }).click();
  await menu.getByRole("link", { name: "Kurtas" }).click();
  await expect(phone).toHaveURL(/\/category\/kurtas$/, { timeout: 25_000 });
  await expect(menu).toBeHidden();
});
