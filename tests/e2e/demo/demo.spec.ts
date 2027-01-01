import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { createAndConfirmPolicies, fillCheckout, fillStoreDetails, signUp, storeUrl } from "../helpers";

/**
 * The 24-step demonstration of the client's brief (TESTING_AND_QUALITY_STRATEGY §9), automated part:
 * the pretend payment gateway, the pretend courier and the local email capture. Each step checks the
 * screen and the database. CI keeps the table of results as "demo-results".
 */
const DIR = "demo-results";
const STATE = `${DIR}/state.json`;
// A failed test starts a new process, so what the steps share is kept in a file.
type State = { ts: number; sub: string; storeId: string; sub2: string; storeId2: string; order1: string; order2: string; order3: string; variantIds: string[] };
const read = (): State => (existsSync(STATE) ? (JSON.parse(readFileSync(STATE, "utf8")) as State) : ({} as State));
const keep = (more: Partial<State>) => {
  mkdirSync(DIR, { recursive: true });
  writeFileSync(STATE, JSON.stringify({ ...read(), ...more }));
};
const S = new Proxy({} as State, { get: (_, key) => read()[key as keyof State] });
const email = (who: string) => `demo_${who}_${S.ts}@test.local`;
const PASSWORD = "Password123!";

/* eslint-disable @typescript-eslint/no-explicit-any -- the facts are plain JSON of many tables */
const facts = (what: "store" | "expire" | "link", id: string): any => JSON.parse(execFileSync(process.execPath, ["node_modules/tsx/dist/cli.mjs", "tests/e2e/demo/facts.ts", what, id], { encoding: "utf8", maxBuffer: 20_000_000 }).trim().split("\n").at(-1)!);
const store = () => facts("store", S.storeId);
const orderOf = (id: string) => store().orders.find((o: any) => o.id === id);
const productOf = (f: any, name: string) => f.products.find((p: any) => p.name === name);
/* eslint-enable @typescript-eslint/no-explicit-any */

const sessionFile = (who: string) => `${DIR}/session-${who}.json`;
async function as(browser: Browser, who: "owner" | "staff" | "shopper" | "guest" | "visitor", more: Parameters<Browser["newContext"]>[0] = {}): Promise<Page> {
  const known = existsSync(sessionFile(who));
  return (await browser.newContext({ ...more, ...(known ? { storageState: sessionFile(who) } : {}) })).newPage();
}
const remember = (context: BrowserContext, who: string) => context.storageState({ path: sessionFile(who) });
const dash = (path = "") => `/dashboard/stores/${S.storeId}${path}`;
const shop = (path = "/") => storeUrl(S.sub, path);
/** The parts of a step that this automatic run cannot prove. They end up in the table. */
const notTested = (text: string) => test.info().annotations.push({ type: "not tested", description: text });

test.describe.configure({ retries: 0, timeout: 180_000 });

test.beforeAll(() => {
  if (!existsSync(STATE)) {
    const ts = Date.now();
    keep({ ts, sub: `demo-a-${ts}`, sub2: `demo-b-${ts}` });
  }
});
test.afterEach(({}, info) => {
  const rows = existsSync(`${DIR}/rows.json`) ? (JSON.parse(readFileSync(`${DIR}/rows.json`, "utf8")) as Record<string, unknown>[]) : [];
  const result = info.status === "passed" ? "PASS" : info.status === "skipped" ? "NOT IN SCOPE YET" : "FAIL";
  const reason = info.error?.message?.replace(/\u001b\[[0-9;]*m/g, "").split("\n").filter(Boolean).slice(0, 3).join(" ").slice(0, 250) ?? "";
  rows.push({ step: info.title, result, notes: [reason, ...info.annotations.filter((a) => ["not tested", "skip"].includes(a.type)).map((a) => a.description)].filter(Boolean).join("; ") });
  writeFileSync(`${DIR}/rows.json`, JSON.stringify(rows));
  writeFileSync(`${DIR}/results.md`, ["# The 24 steps, automatic run", "", "| Step | Result | Notes and what was not tested |", "|---|---|---|", ...rows.map((r) => `| ${r.step} | ${r.result} | ${String(r.notes).replace(/\|/g, "/")} |`), ""].join("\n"));
});

async function createStore(page: Page, name: string, subdomain: string): Promise<string> {
  await page.goto("/dashboard/stores/new");
  await page.fill("#name", name);
  await page.fill("#subdomain", subdomain);
  await expect(page.getByText(`${subdomain}.localhost:3000 is available`)).toBeVisible({ timeout: 25_000 });
  await page.getByText("Fashion", { exact: true }).first().click();
  await page.getByLabel(/Start with sample products/).uncheck();
  await page.getByRole("button", { name: "Create store" }).click();
  await page.waitForURL(/\/dashboard\/stores\/(?!new$)[^/]+$/, { timeout: 40_000 });
  return page.url().split("/dashboard/stores/")[1].split("/")[0];
}

test("01 Create a merchant", async ({ browser }) => {
  const page = await as(browser, "visitor");
  await signUp(page, { name: "Demo Owner", email: email("owner"), password: PASSWORD });
  await remember(page.context(), "owner");
  // The same address again: the same next page, so nobody learns who has an account.
  const other = await as(browser, "visitor");
  await other.goto("/signup");
  await other.fill("#name", "Somebody");
  await other.fill("#email", email("owner"));
  await other.fill("#password", PASSWORD);
  await other.getByRole("checkbox").check();
  await other.getByRole("button", { name: "Create account" }).click();
  await expect(other).toHaveURL(/\/signup\/verify/, { timeout: 25_000 });
  await expect(other.getByText(/already/i)).toHaveCount(0);
  notTested("the verification email in a real mailbox");
});

test("02 Create a store", async ({ browser }) => {
  const page = await as(browser, "owner");
  const refused = (await (await page.request.get("/api/subdomains/check?subdomain=admin")).json()) as { available: boolean; reason: string };
  expect(refused).toMatchObject({ available: false });
  expect(refused.reason).toBeTruthy();
  keep({ storeId: await createStore(page, "Demo Fashion A", S.sub) });
  const f = store();
  expect(f).toMatchObject({ status: "DRAFT", subdomain: S.sub, owner: { emailVerified: expect.any(String) }, members: [{ role: "OWNER" }], subscription: { status: "TRIALING" } });
  expect(f.menus.map((m: { handle: string }) => m.handle).sort()).toEqual(["footer-menu", "main-menu"]);
  expect(f.collections.map((c: { slug: string }) => c.slug)).toEqual(expect.arrayContaining(["new-arrivals", "best-sellers"]));
  const visitor = await as(browser, "visitor");
  expect((await visitor.goto(shop()))?.status()).toBe(404);
  // A second store for the checks of isolation.
  keep({ storeId2: await createStore(page, "Demo Fashion B", S.sub2) });
  await remember(page.context(), "owner");
});

test("03 Select the fashion template", async ({ browser }) => {
  const page = await as(browser, "owner");
  await page.goto(`/preview/${S.storeId}/`, { timeout: 60_000 });
  await expect(page.locator('[data-template="fashion"]').first()).toBeVisible({ timeout: 40_000 });
  expect(await page.content()).not.toMatch(/shruthi/i);
  const f = store();
  expect(f.template.key).toBe("fashion");
  expect(f.storeThemes.map((t: { role: string }) => t.role).sort()).toEqual(["DRAFT", "PUBLISHED"]);
});

test("04 Configure branding", async ({ browser }) => {
  const page = await as(browser, "owner");
  const published = JSON.stringify(store().storeThemes.find((t: { role: string }) => t.role === "PUBLISHED").document);
  await page.goto(dash("/customize"));
  const preview = page.frameLocator('iframe[title="Preview of your store"]');
  await expect(preview.locator('[data-template="fashion"]').first()).toBeVisible({ timeout: 60_000 });
  await page.getByRole("navigation", { name: "Sections" }).getByRole("button", { name: "Colours" }).click();
  const settings = page.getByRole("complementary", { name: "Settings" });
  await settings.getByLabel("Main colour", { exact: true }).locator("xpath=following-sibling::input").fill("#7a1f3d");
  await settings.getByLabel("Accent", { exact: true }).locator("xpath=following-sibling::input").fill("#b00020");
  await expect(preview.locator('[data-template="fashion"]').first()).toHaveCSS("--c-primary", "#7a1f3d", { timeout: 5_000 });
  // Black text on the new accent is hard to read: the editor says so, and the merchant changes it.
  const warning = page.getByText(/Text on the accent/).filter({ hasText: /hard to read/ });
  await expect(warning.first()).toBeVisible();
  await settings.getByLabel("Text on the accent", { exact: true }).locator("xpath=following-sibling::input").fill("#ffffff");
  await expect(warning).toHaveCount(0);
  await expect.poll(() => store().storeThemes.find((t: { role: string }) => t.role === "DRAFT").document.settings.colors.accentText, { timeout: 25_000 }).toBe("#ffffff");
  const themes = store().storeThemes as { role: string; document: { settings: { colors: Record<string, string> } } }[];
  expect(themes.find((t) => t.role === "DRAFT")!.document.settings.colors).toMatchObject({ primary: "#7a1f3d", accent: "#b00020", accentText: "#ffffff" });
  expect(JSON.stringify(themes.find((t) => t.role === "PUBLISHED")!.document)).toBe(published);
  notTested("uploading a logo and changing fonts here (covered by theme-editor and two-shops)");
});

test("05 Add categories", async ({ browser }) => {
  const page = await as(browser, "owner");
  await page.goto(dash("/categories"));
  for (const [name, parent] of [["Sarees", "Top level"], ["Silk Sarees", "Sarees"], ["Kurtas", "Top level"]]) {
    await page.getByLabel("Category name").fill(name);
    await page.getByLabel("Below").selectOption({ label: parent });
    await page.getByRole("button", { name: "Add category" }).click();
    await expect(page.getByRole("button", { name: `Edit ${name}` })).toBeVisible({ timeout: 25_000 });
  }
  // Two levels only: a child is not offered as a parent.
  await expect(page.getByLabel("Below").locator("option", { hasText: "Silk Sarees" })).toHaveCount(0);
  await page.getByRole("button", { name: "Move Kurtas up" }).click();
  await expect(page.getByRole("button", { name: "Move Kurtas up" })).toBeDisabled({ timeout: 20_000 });
  const c = store().categories as { id: string; name: string; parentId: string | null }[];
  expect(c).toHaveLength(3);
  expect(c.find((x) => x.name === "Silk Sarees")!.parentId).toBe(c.find((x) => x.name === "Sarees")!.id);
});

async function addProduct(page: Page, p: { name: string; price: string; mrp?: string; stock?: string; category: RegExp; variants?: () => Promise<void> }) {
  await page.goto(dash("/products/new"));
  await page.fill("#name", p.name);
  await page.fill("#description", "A demo product.");
  await page.fill("#priceRupees", p.price);
  if (p.mrp) await page.fill("#mrpRupees", p.mrp);
  if (p.stock) await page.fill("#inventory", p.stock);
  await page.getByText("Tax and delivery").click();
  await page.fill("#hsnCode", "5007");
  const option = await page.locator("#categoryId option").filter({ hasText: p.category }).first().getAttribute("value");
  await page.locator("#categoryId").selectOption(option!);
  await p.variants?.();
  await page.getByRole("button", { name: "Add product" }).click();
  await page.waitForURL(`**${dash("/products")}`, { timeout: 40_000 });
}

test("06 Add products", async ({ browser }) => {
  const page = await as(browser, "owner");
  await addProduct(page, { name: "Demo Silk Saree", price: "1999", mrp: "2499", stock: "10", category: /Silk Sarees/ });
  await addProduct(page, { name: "</script><script>window.hacked=1</script>", price: "3999", stock: "1", category: /Sarees/ });
  // Pasted code is only text, on the product page of the preview too.
  const bad = store().products.find((p: { name: string }) => p.name.includes("script"));
  await page.goto(`/preview/${S.storeId}/products/${bad.slug}`, { timeout: 60_000 });
  await expect(page.getByRole("heading", { level: 1 })).toContainText("</script>", { timeout: 25_000 });
  expect(await page.evaluate(() => (window as unknown as { hacked?: number }).hacked)).toBeUndefined();
  await page.goto(dash(`/products/${bad.id}`));
  await page.fill("#name", "Demo Festive Lehenga");
  await page.getByText("Google and web address").click();
  await page.fill("#slug", "demo-festive-lehenga");
  await page.getByRole("button", { name: /^Save/ }).first().click();
  await expect.poll(() => store().products.map((p: { name: string }) => p.name), { timeout: 30_000 }).toEqual(["Demo Festive Lehenga", "Demo Silk Saree"]);
  const f = store();
  expect(productOf(f, "Demo Silk Saree")).toMatchObject({ priceInPaise: 199900, mrpInPaise: 249900, inventory: 10, status: "ACTIVE", hsnCode: "5007", publishedAt: expect.any(String) });
  expect(f.drift).toEqual([]);
});

test("07 Add product variants", async ({ browser }) => {
  const page = await as(browser, "owner");
  await addProduct(page, {
    name: "Demo Cotton Kurta", price: "1499", mrp: "1899", category: /Kurtas/,
    variants: async () => {
      await page.getByRole("button", { name: "+ Size" }).click();
      await page.getByLabel("Add to Size").fill("S, M, L");
      await page.getByRole("button", { name: "+ Colour" }).click();
      await page.getByLabel("Add to Colour").fill("Maroon, Black");
      await page.getByRole("button", { name: "Change Maroon" }).click();
      await page.getByLabel("HEX of Maroon").fill("#7a1f3d");
      const many = page.getByRole("group", { name: "Change many at once" });
      await many.getByLabel("Stock").fill("3");
      await many.getByRole("button", { name: "Set" }).click();
      await page.getByLabel("Stock of M / Maroon").fill("5");
      await page.getByLabel("Stock of L / Black").fill("0");
    },
  });
  const kurta = () => productOf(store(), "Demo Cotton Kurta");
  const first = kurta();
  expect(first.variants).toHaveLength(6);
  const ids = first.variants.map((v: { id: string }) => v.id);
  keep({ variantIds: ids });
  // Another price and one more size: the six variants stay the same ones.
  await page.goto(dash(`/products/${first.id}`));
  await page.getByLabel("Price (₹) of S / Black").fill("1599");
  await page.getByLabel("Add to Size").fill("XL");
  await page.getByLabel("Add to Size").press("Enter");
  await expect(page.getByText("XL / Black")).toBeVisible();
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect.poll(() => kurta().variants.length, { timeout: 30_000 }).toBe(8);
  const after = kurta().variants as { id: string; title: string; priceInPaise: number; inventory: number }[];
  expect(after.map((v) => v.id)).toEqual(expect.arrayContaining(ids));
  expect(after.find((v) => v.title === "S / Black")!.priceInPaise).toBe(159900);
  expect(after.find((v) => v.title === "M / Maroon")!.inventory).toBe(5);
});

test("08 Upload product images", async ({ browser }) => {
  const page = await as(browser, "owner");
  const { id } = productOf(store(), "Demo Cotton Kurta");
  await page.goto(dash(`/products/${id}`));
  await page.getByLabel("Upload photos").setInputFiles({ name: "fake.jpg", mimeType: "image/jpeg", buffer: Buffer.from("this is no picture") });
  await expect(page.getByRole("alert").filter({ hasText: /\w/ }).first()).toBeVisible({ timeout: 25_000 });
  const colour = (r: number, g: number, b: number) => execFileSync(process.execPath, ["-e", `require("sharp")({create:{width:900,height:1200,channels:3,background:{r:${r},g:${g},b:${b}}}}).png().toBuffer().then(b=>process.stdout.write(b))`]);
  await page.getByLabel("Upload photos").setInputFiles([{ name: "maroon.png", mimeType: "image/png", buffer: colour(122, 31, 61) }, { name: "black.png", mimeType: "image/png", buffer: colour(20, 20, 20) }]);
  await page.getByLabel("Description of photo 1").fill("Kurta in maroon", { timeout: 40_000 });
  await page.getByLabel("Colour of photo 1").selectOption("Maroon");
  await page.getByLabel("Description of photo 2").fill("Kurta in black", { timeout: 40_000 });
  await page.getByLabel("Colour of photo 2").selectOption("Black");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect.poll(() => productOf(store(), "Demo Cotton Kurta").media.map((m: { position: number }) => m.position).sort(), { timeout: 30_000 }).toEqual([0, 1]);
  notTested("changing the order by dragging; a photo in use cannot be deleted (covered by catalog-v2)");
});

test("09 Configure navigation", async ({ browser }) => {
  const page = await as(browser, "owner");
  await page.goto(dash("/navigation"));
  const menu = page.getByRole("region", { name: "Main menu" });
  const add = async (kind: string, which: RegExp | null, label: string) => {
    await menu.getByLabel("Opens").last().selectOption({ label: kind });
    if (which) {
      const value = await menu.getByLabel("Which one").last().locator("option").filter({ hasText: which }).first().getAttribute("value");
      await menu.getByLabel("Which one").last().selectOption(value!);
    }
    await menu.getByLabel("Name in the menu").last().fill(label);
    await menu.getByRole("button", { name: "Add link" }).click();
    await expect(menu.getByRole("button", { name: `Edit ${label}` })).toBeVisible({ timeout: 25_000 });
  };
  await add("All products", null, "Shop");
  await add("Category", /^Sarees$/, "Sarees");
  await menu.getByRole("button", { name: /^Put Sarees below/ }).click();
  await expect(menu.getByRole("button", { name: "Move Sarees to the first level" })).toBeVisible({ timeout: 20_000 });
  await add("Category", /Kurtas/, "Kurtas");
  await menu.getByRole("button", { name: /^Put Kurtas below/ }).click();
  await expect(menu.getByRole("button", { name: "Move Kurtas to the first level" })).toBeVisible({ timeout: 20_000 });
  const items = store().menus.find((m: { handle: string }) => m.handle === "main-menu").items as { id: string; label: string; parentId: string | null; linkKind: string; linkRefId: string | null }[];
  const parent = items.find((i) => i.label === "Shop")!;
  expect(items.filter((i) => i.parentId === parent.id).map((i) => [i.label, i.linkKind, Boolean(i.linkRefId)])).toEqual(expect.arrayContaining([["Sarees", "CATEGORY", true], ["Kurtas", "CATEGORY", true]]));
});

test("10 Create pages", async ({ browser }) => {
  const page = await as(browser, "owner");
  await page.goto(dash("/pages/new"));
  await page.getByLabel("Title", { exact: true }).fill("About us");
  await page.getByLabel("Text", { exact: true }).fill("## Who we are\n\nWe weave **slowly**.\n\n- Cotton\n- Silk");
  await page.getByLabel("Status").selectOption("0");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(() => store().pages.find((p: { slug: string }) => p.slug === "about-us")?.status, { timeout: 30_000 }).toBe("DRAFT");
  await page.goto(dash("/pages"));
  await page.getByRole("link", { name: "Edit About us" }).click();
  await page.getByLabel("Status").selectOption("1", { timeout: 25_000 });
  await page.getByLabel("Add to a menu").selectOption({ label: "Footer menu" });
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(() => store().pages.find((p: { slug: string }) => p.slug === "about-us")?.status, { timeout: 30_000 }).toBe("PUBLISHED");
  expect(store().menus.find((m: { handle: string }) => m.handle === "footer-menu").items.map((i: { linkKind: string }) => i.linkKind)).toContain("PAGE");
});

test("11 Configure policies", async ({ browser }) => {
  const page = await as(browser, "owner");
  await fillStoreDetails(page, S.storeId, { storeName: "Demo Fashion A", legalName: "Demo Fashion Private Limited", email: "help@demo-a.test" });
  await createAndConfirmPolicies(page, S.storeId);
  const policies = store().policies as { policyType: string; isPublished: boolean }[];
  expect(new Set(policies.map((p) => p.policyType)).size).toBe(5);
  expect(policies.every((p) => p.isPublished)).toBe(true);
  notTested("the words of the policies by a lawyer");
});

test("12 Customise homepage sections and publish", async ({ browser }) => {
  const page = await as(browser, "owner");
  page.on("dialog", (dialog) => void dialog.accept());
  await page.goto(dash("/customize"));
  const preview = page.frameLocator('iframe[title="Preview of your store"]');
  const sections = page.getByRole("navigation", { name: "Sections" });
  const settings = page.getByRole("complementary", { name: "Settings" });
  await expect(preview.getByRole("heading", { name: "The new season." })).toBeVisible({ timeout: 60_000 });
  await sections.getByRole("button", { name: "Hero slider", exact: true }).click();
  await settings.getByRole("button", { name: /^Slide/ }).click();
  await settings.getByLabel("Heading").fill("The Festive Edit");
  await expect(preview.getByRole("heading", { name: "The Festive Edit" })).toBeVisible({ timeout: 25_000 });
  await expect(page.locator("header [role=status]").first()).toHaveText("Saved", { timeout: 25_000 });
  const documentOf = (role: string) => JSON.stringify(store().storeThemes.find((t: { role: string }) => t.role === role).document);
  expect(documentOf("DRAFT")).not.toBe(documentOf("PUBLISHED"));
  await page.getByRole("button", { name: "Publish", exact: true }).click();
  await page.getByRole("button", { name: "Publish now" }).click();
  await expect(page.getByText(/Published\. Shoppers see/)).toBeVisible({ timeout: 25_000 });
  expect(documentOf("DRAFT")).toBe(documentOf("PUBLISHED"));
  expect(store().themeVersions.length).toBeGreaterThanOrEqual(1);
  notTested("moving and hiding sections here (covered by theme-editor)");
});

test("13 Connect a payment provider in test mode", async ({ browser }) => {
  const page = await as(browser, "owner");
  await page.goto(dash("/payments"));
  for (const name of [/^Cash on delivery/, /^Practice payments/]) {
    const way = page.getByRole("switch", { name });
    if ((await way.getAttribute("aria-checked", { timeout: 25_000 })) !== "true") await way.click();
    await expect(way).toHaveAttribute("aria-checked", "true", { timeout: 25_000 });
  }
  await page.getByRole("button", { name: /Save Cash on Delivery/i }).click();
  await expect(page.getByText(/COD settings saved/i)).toBeVisible({ timeout: 25_000 });
  expect(store().integrations.filter((i: { isEnabled: boolean }) => i.isEnabled).map((i: { provider: string }) => i.provider).sort()).toEqual(["COD", "MOCK"]);
  notTested("real Razorpay and PhonePe test accounts: no keys yet");
});

test("14 Configure shipping and a coupon", async ({ browser }) => {
  const page = await as(browser, "owner");
  await page.goto(dash("/settings"));
  await page.locator("#freeShippingThresholdRupees").fill("999", { timeout: 25_000 });
  await page.locator("#flatShippingRupees").fill("79");
  await page.getByRole("button", { name: "Save shipping" }).click();
  await expect.poll(() => { const f = store(); return [f.flatShippingInPaise, f.freeShippingThresholdInPaise]; }, { timeout: 30_000 }).toEqual([7900, 99900]);
  await page.goto(dash("/discounts"));
  await page.getByLabel("Code", { exact: true }).fill("DEMO10");
  await page.getByLabel("Percent (1-100)").fill("10");
  await page.getByRole("button", { name: "Create discount" }).click();
  await expect.poll(() => store().discounts, { timeout: 30_000 }).toMatchObject([{ code: "DEMO10" }]);
  notTested("a real Shiprocket account: none yet");
});

test("15 Publish the storefront", async ({ browser }) => {
  const visitor = await as(browser, "visitor");
  expect((await visitor.goto(shop()))?.status()).toBe(404);
  const page = await as(browser, "owner");
  await page.goto(dash("/onboarding?step=8"));
  await page.getByRole("button", { name: /Go Live now/i }).click({ timeout: 25_000 });
  await expect(page.getByText("Your store is LIVE!")).toBeVisible({ timeout: 30_000 });
  expect(store().status).toBe("ACTIVE");
  await visitor.goto(shop(), { timeout: 60_000 });
  await expect(visitor.getByRole("heading", { name: "The Festive Edit" })).toBeVisible({ timeout: 40_000 });
  for (const file of ["/robots.txt", "/sitemap.xml"]) expect((await visitor.goto(shop(file)))?.status(), file).toBe(200);
});

test("16 Connect a test domain", async ({ browser }) => {
  const page = await as(browser, "owner");
  const hostname = `shop-${S.ts}.example.com`;
  await page.goto(dash("/settings"));
  await page.locator("#domain").fill(hostname, { timeout: 25_000 });
  await page.getByRole("button", { name: "Add domain" }).click();
  await expect(page.getByRole("region", { name: hostname }).getByText(`_shopit-verify.shop-${S.ts}`)).toBeVisible({ timeout: 25_000 });
  // Without the DNS record it is not used, and no certificate is allowed for it.
  expect((await page.request.get(`/api/internal/domain-allowed?domain=${hostname}`)).status()).toBe(404);
  expect(store().domains.find((d: { hostname: string }) => d.hostname === hostname).status).not.toBe("VERIFIED");
  notTested("real DNS, certificate and redirect to the own domain: needs staging and a test domain (Phase 15)");
});

for (const [view, width, height] of [["computer", 1280, 900], ["phone", 390, 844]] as const) {
  test(`17 Browse as a customer, on a ${view}`, async ({ browser }) => {
    const page = await as(browser, "visitor", { viewport: { width, height } });
    const clean = async (where: string) => {
      const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
      expect(violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => `${where} ${v.id}: ${v.nodes[0].target}`)).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), where).toBeLessThanOrEqual(0);
      const html = await page.content();
      expect(html, where).not.toMatch(/shruthi|Demo Fashion B/i);
      expect(await page.locator('a[href*="/storefront/"]').count(), where).toBe(0);
    };
    await page.goto(shop(), { timeout: 60_000 });
    await expect(page.locator("h1")).toHaveCount(1, { timeout: 25_000 });
    await clean("home");
    await page.goto(shop("/products?color=maroon&size=m"));
    await expect(page.getByText("1 product", { exact: true })).toBeVisible({ timeout: 25_000 });
    await clean("listing");
    await page.goto(shop("/search?q=kurta"));
    await expect(page.getByRole("link", { name: /Demo Cotton Kurta/ }).first()).toBeVisible({ timeout: 25_000 });
    await page.goto(shop("/products/demo-cotton-kurta"));
    const main = page.getByRole("main");
    await main.getByTitle("Black").click({ timeout: 25_000 });
    await expect(main.getByRole("radio", { name: /^L\b/ })).not.toBeChecked();
    await main.getByTitle("Maroon").click();
    await main.getByRole("radio", { name: /^M\b/ }).locator("..").click();
    await expect(main.getByRole("img", { name: "Kurta in maroon" }).first()).toBeVisible();
    for (let i = 0; i < 4; i += 1) await main.getByRole("button", { name: "One more" }).click();
    await expect(main.getByRole("button", { name: "One more" })).toBeDisabled(); // five are there
    await clean("product");
    expect(await page.locator('script[type="application/ld+json"]').count()).toBeGreaterThan(0);
    await page.goto(shop("/products/demo-festive-lehenga"));
    await expect(page.getByText("Only 1 left")).toBeVisible({ timeout: 25_000 });
    for (const path of ["/pages/about-us", "/contact"]) expect((await page.goto(shop(path)))?.status(), path).toBe(200);
    for (const path of ["/no-such-page", "/dashboard", `/storefront/${S.sub}`]) expect((await page.goto(shop(path)))?.status(), path).toBe(404);
  });
}

test("18 Register as a shopper", async ({ browser }) => {
  const page = await as(browser, "visitor");
  await page.goto(shop("/account/register"));
  await expect(page.getByRole("checkbox")).not.toBeChecked({ timeout: 25_000 });
  await page.getByLabel("First name").fill("Meera");
  await page.getByLabel("Email", { exact: true }).fill(email("shopper"));
  await page.getByLabel("Password").fill("Indigo-Vat-7");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/account\/verify/, { timeout: 25_000 });
  await page.getByLabel("6-digit code").fill((await page.getByText(/Test code:/).innerText()).match(/\d{6}/)![0]);
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page).toHaveURL(/\/account$/, { timeout: 25_000 });
  await remember(page.context(), "shopper");
  expect(store().customers).toMatchObject([{ email: email("shopper"), hasAccount: true, acceptsMarketing: false }]);
  expect(facts("store", S.storeId2).customers).toEqual([]);
});

async function putInBag(page: Page, path: string, choose?: () => Promise<void>) {
  await page.goto(shop(path));
  await choose?.();
  await page.getByRole("main").getByRole("button", { name: "Add to bag" }).first().click({ timeout: 25_000 });
  await expect(page.getByRole("status").filter({ hasText: "Added to bag" })).toBeVisible({ timeout: 25_000 });
}
const idFrom = (url: string) => /\/order\/(ord_\w+)/.exec(decodeURIComponent(url))![1];

test("19 Place orders: paid online, cash, and left unpaid", async ({ browser }) => {
  const guest = await as(browser, "visitor");
  await putInBag(guest, "/products/demo-cotton-kurta", async () => {
    await guest.getByRole("main").getByTitle("Maroon").click({ timeout: 25_000 });
    await guest.getByRole("main").getByRole("radio", { name: /^M\b/ }).locator("..").click();
  });
  await putInBag(guest, "/products/demo-silk-saree");
  await guest.goto(shop("/cart"));
  await guest.getByLabel("Coupon code").fill("DEMO10");
  await guest.getByRole("button", { name: "Apply" }).click();
  await expect(guest.getByText("Coupon DEMO10 applied")).toBeVisible({ timeout: 25_000 });
  await guest.goto(shop("/checkout"));
  await fillCheckout(guest, "Asha Guest", email("guest"));
  await guest.getByRole("radio", { name: /Mock Gateway/ }).check();
  await expect(guest.getByRole("button", { name: "Pay ₹3,148.20" })).toBeEnabled({ timeout: 25_000 });
  await guest.getByRole("button", { name: "Pay ₹3,148.20" }).dblclick();
  await expect(guest).toHaveURL(/\/dev\/phonepe-mock/, { timeout: 40_000 });
  await guest.getByRole("button", { name: /Simulate success/i }).click();
  await expect(guest.getByText(/Order confirmed!/i)).toBeVisible({ timeout: 40_000 });
  keep({ order1: idFrom(guest.url()) });
  await remember(guest.context(), "guest");
  await guest.reload();
  await expect(guest.getByText(/Order confirmed!/i)).toBeVisible({ timeout: 25_000 });

  const shopper = await as(browser, "shopper");
  await putInBag(shopper, "/products/demo-festive-lehenga");
  await shopper.goto(shop("/checkout"));
  await fillCheckout(shopper, "Meera Shopper", email("shopper"));
  await shopper.getByLabel(/Cash on Delivery \(COD\)/i).check();
  await shopper.getByRole("button", { name: /Place COD order/i }).click();
  await expect(shopper.getByText(/Order placed \(Cash on Delivery\)/i)).toBeVisible({ timeout: 40_000 });
  keep({ order2: idFrom(shopper.url()) });
  await shopper.goto(shop("/products/demo-festive-lehenga"));
  await expect(shopper.getByRole("button", { name: "Sold out" }).first()).toBeDisabled({ timeout: 25_000 });

  const leaver = await as(browser, "visitor");
  await putInBag(leaver, "/products/demo-silk-saree");
  await leaver.goto(shop("/checkout"));
  await fillCheckout(leaver, "Left Early", email("leaver"));
  await leaver.getByRole("radio", { name: /Mock Gateway/ }).check();
  await leaver.getByRole("button", { name: /^Pay ₹/ }).click();
  await expect(leaver).toHaveURL(/\/dev\/phonepe-mock/, { timeout: 40_000 });
  keep({ order3: idFrom(leaver.url()) });

  const f = store();
  expect(f.orders).toHaveLength(3);
  const one = orderOf(S.order1);
  expect(one).toMatchObject({ status: "CONFIRMED", paymentStatus: "PAID", totalInPaise: 314820, discountInPaise: 34980, shippingInPaise: 0, idempotencyKey: expect.any(String), invoice: { totalInPaise: 314820 } });
  expect(one.payments).toMatchObject([{ status: "SUCCESS", amountInPaise: 314820 }]);
  expect(one.items.reduce((sum: number, i: { discountInPaise: number }) => sum + i.discountInPaise, 0)).toBe(34980);
  expect(orderOf(S.order2)).toMatchObject({ status: "CONFIRMED", paymentStatus: "COD_PENDING", totalInPaise: 399900, invoice: null });
  expect(orderOf(S.order3)).toMatchObject({ status: "PENDING_PAYMENT", invoice: null });
  expect(f.discounts).toMatchObject([{ usageCount: 1 }]);
  notTested("a payment in the Razorpay window");
});

test("20 Process the order as staff", async ({ browser }) => {
  const owner = await as(browser, "owner");
  await owner.goto(dash("/staff"));
  await owner.locator("#email").fill(email("staff"), { timeout: 25_000 });
  await owner.locator("#role").selectOption("ORDER_STAFF");
  await owner.getByRole("button", { name: "Send invite" }).click();
  const invite = await owner.locator('input[readonly][value*="/dashboard/invites/"]').inputValue({ timeout: 25_000 });
  const staff = await as(browser, "visitor");
  await signUp(staff, { name: "Demo Staff", email: email("staff"), password: PASSWORD });
  await staff.goto(invite);
  await staff.getByRole("button", { name: "Accept invitation" }).click({ timeout: 25_000 });
  await staff.waitForURL(`**${dash()}`, { timeout: 40_000 });
  await remember(staff.context(), "staff");
  const nav = staff.getByRole("navigation", { name: "Store navigation" });
  await expect(nav.getByRole("link", { name: "Orders" })).toBeVisible({ timeout: 25_000 });
  await expect(nav.getByRole("link", { name: "Billing" })).toHaveCount(0);

  const ship = async (id: string, number: string) => {
    await staff.goto(dash(`/orders/${id}`));
    await staff.getByLabel("Delivered by").fill("India Post", { timeout: 25_000 });
    await staff.getByLabel("Tracking number (optional)").fill(number);
    await staff.getByRole("button", { name: "Pack parcel" }).click();
    await staff.getByRole("button", { name: "Handed over" }).click({ timeout: 25_000 });
    await expect(staff.getByText("The parcel left the shop.")).toBeVisible({ timeout: 25_000 });
  };
  await ship(S.order1, "DEMO111");
  await expect(staff.getByText("Refund", { exact: true })).toHaveCount(0); // not this role
  expect((await staff.request.get(`/api/stores/${S.storeId}/invoices/${S.order1}/pdf`)).headers()["content-type"]).toBe("application/pdf");
  expect((await staff.goto(dash(`/orders/packing-slips?ids=${S.order1}`)))?.status()).toBe(200);
  await ship(S.order2, "DEMO222");
  await staff.goto(dash(`/orders/${S.order3}`));
  await expect(staff.getByRole("heading", { level: 1 })).toBeVisible({ timeout: 25_000 });
  await expect(staff.getByRole("button", { name: "Pack parcel" })).toHaveCount(0);
  await staff.goto(dash("/customize"));
  await expect(staff.getByText(/Access denied/)).toBeVisible({ timeout: 25_000 });
  const one = orderOf(S.order1);
  expect(one).toMatchObject({ status: "SHIPPED", fulfillmentStatus: "IN_TRANSIT", refunds: [] });
  expect(one.shipments).toHaveLength(1);
  expect(one.shipments[0].items).toHaveLength(2);
  expect(one.events.some((e: { actorType: string; actorUserId: string | null }) => e.actorType === "STAFF" && e.actorUserId)).toBe(true);
});

test("21 Stock and payment status", async ({ browser }) => {
  expect(facts("expire", S.order3)).toMatchObject({ closed: 1 });
  expect(orderOf(S.order3)).toMatchObject({ status: "FAILED" });
  const saree = productOf(store(), "Demo Silk Saree");
  expect(saree.inventory).toBe(9); // the unpaid order took nothing, and nothing came back
  const page = await as(browser, "owner");
  await page.goto(dash(`/inventory/${saree.id}`));
  await page.getByLabel(/^Change stock of/).first().fill("2", { timeout: 25_000 });
  await page.getByLabel("Note").first().fill("Stock count");
  await page.getByRole("button", { name: "Apply" }).first().click();
  await expect(page.getByText("Stock is now 11")).toBeVisible({ timeout: 25_000 });
  const f = store();
  expect(productOf(f, "Demo Cotton Kurta").variants.find((v: { title: string }) => v.title === "M / Maroon").inventory).toBe(4);
  expect(productOf(f, "Demo Festive Lehenga").inventory).toBe(0);
  expect(f.drift).toEqual([]);
  expect(f.movements.filter((m: { reason: string }) => m.reason === "MANUAL_ADJUSTMENT")).toMatchObject([{ delta: 2 }]);
  notTested("comparing with the Razorpay dashboard");
});

test("22 Customer notifications", async ({ browser }) => {
  // Sent by the worker, as in production.
  await expect.poll(() => (store().emails as { eventType: string; orderId: string; status: string }[]).filter((e) => e.orderId === S.order1 && e.status === "SENT").map((e) => e.eventType).sort(), { timeout: 60_000 }).toEqual(expect.arrayContaining(["MERCHANT_NEW_ORDER", "ORDER_CONFIRMED", "ORDER_SHIPPED"]));
  const emails = store().emails as { eventType: string; orderId: string | null; recipient: string }[];
  const keys = emails.filter((e) => e.orderId).map((e) => `${e.eventType}:${e.orderId}`);
  expect(new Set(keys).size).toBe(keys.length);
  expect(emails.find((e) => e.eventType === "ORDER_CONFIRMED" && e.orderId === S.order1)!.recipient).toBe(email("guest"));
  expect((facts("store", S.storeId2).emails as unknown[]).length).toBe(0);
  const page = await as(browser, "owner");
  await page.goto(dash("/notifications"));
  await expect(page.getByRole("listitem").filter({ hasText: `Order confirmed to ${email("guest")}` })).toContainText("Sent", { timeout: 25_000 });
  notTested("arrival in real mailboxes: no email service yet");
});

test("23 Order tracking", async ({ browser }) => {
  const stranger = await as(browser, "visitor");
  expect((await stranger.goto(shop(`/order/${S.order1}/confirmation`)))?.status()).toBe(404);
  await stranger.goto(shop(facts("link", S.order1)));
  await expect(stranger.getByText(/tracking number DEMO111/).first()).toBeVisible({ timeout: 40_000 });
  expect(stranger.url()).not.toContain("t=");
  const { orderNumber } = orderOf(S.order1);
  await stranger.goto(shop("/track"));
  await stranger.getByLabel("Order number").fill(orderNumber);
  for (let i = 0; i < 6; i += 1) {
    await stranger.getByLabel(/Email or phone/).fill(`90000000${10 + i}`);
    await stranger.getByRole("button", { name: "Track order" }).click();
    await expect(stranger.getByRole("button", { name: "Track order" })).toBeEnabled({ timeout: 20_000 });
  }
  await expect(stranger.getByText(/Too many attempts/)).toBeVisible({ timeout: 25_000 });

  const staff = await as(browser, "staff");
  staff.on("dialog", (dialog) => void dialog.accept()); // "Has the parcel arrived?"
  for (const id of [S.order1, S.order2]) {
    await staff.goto(dash(`/orders/${id}`));
    await staff.getByRole("button", { name: "Delivered", exact: true }).click({ timeout: 25_000 });
    await expect(staff.getByText("The parcel was delivered.")).toBeVisible({ timeout: 25_000 });
  }
  const shopper = await as(browser, "shopper");
  await shopper.goto(shop("/account/orders"));
  await shopper.getByRole("link", { name: `Order ${orderOf(S.order2).orderNumber}` }).click({ timeout: 25_000 });
  await expect(shopper.getByRole("main").getByText("Delivered", { exact: true }).first()).toBeVisible({ timeout: 25_000 });
  expect(orderOf(S.order1)).toMatchObject({ status: "DELIVERED", shipments: [{ status: "DELIVERED", deliveredAt: expect.any(String) }] });
  expect(orderOf(S.order2)).toMatchObject({ status: "DELIVERED", paymentStatus: "COD_COLLECTED" });
});

test("24 Return and refund", async ({ browser }) => {
  const guest = await as(browser, "visitor");
  await guest.goto(shop(facts("link", S.order1)));
  await guest.getByRole("button", { name: "Return items" }).click({ timeout: 40_000 });
  await guest.getByLabel("How many of Demo Silk Saree").selectOption("1");
  await guest.getByLabel("Reason").selectOption("Size or fit");
  await guest.getByRole("button", { name: "Ask for a return" }).click();
  await expect(guest.getByText(/Return requested\. The store will answer/)).toBeVisible({ timeout: 25_000 });

  const owner = await as(browser, "owner");
  await owner.goto(dash("/returns"));
  await owner.getByRole("button", { name: "Approve" }).click({ timeout: 25_000 });
  await owner.getByRole("button", { name: "Items received" }).click({ timeout: 25_000 });
  await expect(owner.getByLabel("Refund (₹)")).toHaveValue("1799.10", { timeout: 25_000 });
  await owner.getByRole("button", { name: "Refund", exact: true }).click();
  await expect.poll(() => orderOf(S.order1).refunds.map((r: { status: string; amountInPaise: number }) => [r.status, r.amountInPaise]), { timeout: 30_000 }).toEqual([["PROCESSED", 179910]]);
  const f = store();
  expect(orderOf(S.order1)).toMatchObject({ status: "DELIVERED", paymentStatus: "PARTIALLY_REFUNDED", creditNotes: [{ totalInPaise: 179910 }], returnRequests: [{ status: "REFUNDED" }] });
  expect(productOf(f, "Demo Silk Saree").inventory).toBe(12);
  expect(f.drift).toEqual([]);
  notTested("a guest who opens an account later (covered by integration tests); a refund in Razorpay test mode");
});

test("24 Review with photo, approval and answer", async ({ browser }) => {
  const shopper = await as(browser, "shopper");
  await shopper.goto(shop(`/account/orders/${orderOf(S.order2).orderNumber}`));
  await shopper.getByRole("link", { name: "Write a review" }).first().click({ timeout: 40_000 });
  await expect(shopper.getByRole("heading", { name: "Write a review" })).toBeVisible({ timeout: 25_000 });
  const slug = new URL(shopper.url()).pathname.split("/").at(-1)!;
  await shopper.getByRole("radio", { name: "4 stars" }).locator("..").click();
  await shopper.getByLabel("Title (optional)").fill("Worth the wait");
  await shopper.getByLabel("Your review").fill("The cloth is soft and the colour is true.");
  await expect(shopper.getByLabel("Name to show")).toHaveValue("Meera");
  const picture = execFileSync(process.execPath, ["-e", `require("sharp")({create:{width:600,height:600,channels:3,background:{r:90,g:60,b:40}}}).png().toBuffer().then(b=>process.stdout.write(b))`]);
  await shopper.getByLabel("Add photos").setInputFiles({ name: "worn.png", mimeType: "image/png", buffer: picture });
  await expect(shopper.getByRole("img", { name: "Your photo 1" })).toBeVisible({ timeout: 25_000 });
  const { violations } = await new AxeBuilder({ page: shopper }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  expect(violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => `${v.id}: ${v.nodes[0].target}`)).toEqual([]);
  await shopper.getByRole("button", { name: "Send review" }).click();
  await expect(shopper.getByText(/It will appear once the store has approved it/)).toBeVisible({ timeout: 25_000 });

  // Nobody sees it before the merchant agrees.
  const visitor = await as(browser, "visitor");
  await visitor.goto(shop(`/products/${slug}`));
  await expect(visitor.getByText("No reviews yet. Did you buy this?")).toBeVisible({ timeout: 40_000 });

  const owner = await as(browser, "owner");
  await owner.goto(dash("/reviews"));
  await owner.getByRole("button", { name: "Answer" }).click({ timeout: 25_000 });
  await owner.getByLabel("Your answer").fill("Thank you, Meera!");
  await owner.getByRole("button", { name: "Save answer" }).click();
  await expect(owner.getByText("Thank you, Meera!")).toBeVisible({ timeout: 25_000 });
  await owner.getByRole("button", { name: "Approve" }).click();
  await expect(owner.getByText("No reviews are waiting for you.")).toBeVisible({ timeout: 25_000 });

  await visitor.goto(shop(`/products/${slug}`));
  const reviews = visitor.locator("#reviews");
  for (const words of ["Worth the wait", "Thank you, Meera!", "1 review"]) await expect(reviews.getByText(words, { exact: true })).toBeVisible({ timeout: 25_000 });
  await expect(reviews.getByText(/verified buyer/)).toBeVisible();
  await expect(reviews.getByRole("img", { name: "Photo 1 from Meera" })).toBeVisible();
  await shopper.goto(shop(`/account/orders/${orderOf(S.order2).orderNumber}`));
  await expect(shopper.getByText("You reviewed this item")).toBeVisible({ timeout: 25_000 });
  expect(store().reviews).toMatchObject([{ rating: 4, status: "APPROVED", isVerifiedBuyer: true, media: [{ position: 0 }] }]);
});

test("24 Reports, customers and the to-do list agree with the orders", async ({ browser }) => {
  const page = await as(browser, "owner");
  const problems: string[] = [];
  const clean = async (where: string) => {
    const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
    problems.push(...violations.filter((v) => v.impact === "serious" || v.impact === "critical").map((v) => `${where} ${v.id}: ${v.nodes.map((n) => n.target).join(" ; ")}`));
  };
  // 3,148.20 paid online and 3,999.00 in cash, minus 1,799.10 paid back; the order nobody paid is not in it.
  await page.goto(dash("/analytics"));
  await expect(page.getByText("₹5,348.10").first()).toBeVisible({ timeout: 40_000 });
  await expect(page.getByRole("region").or(page.locator("section")).filter({ hasText: "Shop visits" }).getByText("Put something in the bag")).toBeVisible();
  await clean("analytics");
  const file = await page.request.get(`/api/stores/${S.storeId}/reports/sales`);
  expect((await file.text()).trim().split("\n").at(-1)).toMatch(/,2,.*,5348\.10$/);

  await page.goto(dash());
  await expect(page.getByRole("heading", { name: "To do", exact: true })).toBeVisible({ timeout: 25_000 });
  await expect(page.getByText("₹5,348.10").first()).toBeVisible();
  await clean("overview");

  await page.goto(dash("/customers"));
  await page.getByRole("link", { name: "Meera" }).click({ timeout: 25_000 });
  await expect(page.getByRole("link", { name: orderOf(S.order2).orderNumber })).toBeVisible({ timeout: 25_000 });
  await page.getByLabel("Note").fill("Prefers evenings");
  await page.getByLabel("Tags, separated by commas").fill("VIP");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Saved.")).toBeVisible({ timeout: 25_000 });
  await clean("customer");
  for (const path of ["/customers?tag=VIP", "/activity?type=Customer", "/reviews?status=APPROVED", "/inbox", "/discounts", "/settings"]) {
    await page.goto(dash(path));
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible({ timeout: 25_000 });
    await clean(path);
  }
  expect(problems).toEqual([]);
});
