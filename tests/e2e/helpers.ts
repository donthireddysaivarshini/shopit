import { execFileSync } from "node:child_process";
import { expect, type Page } from "@playwright/test";

/** Stores are served on their own host, also locally. Browsers resolve *.localhost by themselves. */
export function storeUrl(subdomain: string, path = "/"): string {
  return `http://${subdomain}.localhost:3000${path}`;
}

/** Signs in as the seeded demo merchant and opens the demo store. Returns the store id. */
export async function openDemoStoreDashboard(page: Page): Promise<string> {
  await page.goto("/login");
  await page.getByLabel("Email").fill("demo@shopit.app");
  await page.getByLabel("Password").fill("password123");
  await page.getByRole("button", { name: /Sign in/i }).click();
  await expect(page).toHaveURL(/\/dashboard/, { timeout: 25_000 });
  await page.getByRole("link", { name: /Demo Coffee Co\./i }).click();
  await expect(page).toHaveURL(/\/dashboard\/stores\/(?!new)[^/]+$/, { timeout: 25_000 });
  return page.url().split("/dashboard/stores/")[1].split("/")[0];
}

export async function fillCheckout(page: Page, name: string, email = "shopper@example.com"): Promise<void> {
  await page.getByLabel("Full name").fill(name);
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Phone", { exact: true }).fill("9876543210");
  await page.getByLabel("Address", { exact: true }).fill("42 Indiranagar");
  await page.getByLabel("City", { exact: true }).fill("Bengaluru");
  await page.getByLabel("Pincode", { exact: true }).fill("560038");
  await page.getByLabel("State", { exact: true }).selectOption("Karnataka");
}

/** Signs up, enters the emailed code (shown on the page in test mode) and lands in the dashboard. */
export async function signUp(page: Page, input: { name: string; email: string; password: string }): Promise<void> {
  // Every new merchant comes from an address of their own; the limit of sign-ups per address stays on.
  const part = () => 1 + Math.floor(Math.random() * 254);
  await page.setExtraHTTPHeaders({ "x-forwarded-for": `10.${part()}.${part()}.${part()}` });
  await page.goto("/signup");
  await page.fill("#name", input.name);
  await page.fill("#email", input.email);
  await page.fill("#password", input.password);
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/signup\/verify/, { timeout: 25_000 });
  const code = (await page.getByText(/Dev OTP:/).innerText()).match(/\d{6}/)![0];
  await page.getByLabel("6-digit code").fill(code);
  await page.getByRole("button", { name: "Continue" }).click();
  await page.waitForURL(/\/dashboard/, { timeout: 25_000 });
  await page.setExtraHTTPHeaders({});
}

export type StoreDetails = { storeName: string; legalName: string; email: string };
/** The first step of the setup, for a seller without a GST number. */
export async function fillStoreDetails(page: Page, storeId: string, d: StoreDetails): Promise<void> {
  await page.goto(`/dashboard/stores/${storeId}/onboarding?step=1`);
  await page.getByLabel("Store name").fill(d.storeName, { timeout: 25_000 });
  await page.getByLabel(/^Legal name/).fill(d.legalName);
  await page.getByLabel("Address", { exact: true }).fill("12, 100 Feet Road");
  await page.getByLabel("City", { exact: true }).fill("Bengaluru");
  await page.getByLabel("Pincode", { exact: true }).fill("560038");
  await page.getByLabel("State", { exact: true }).selectOption({ label: "Karnataka" });
  await page.getByLabel("Do you have a GST number?").selectOption("no");
  await page.getByLabel("Email", { exact: true }).fill(d.email);
  await page.getByLabel("Phone", { exact: true }).fill("9876543210");
  await page.getByLabel("Who answers complaints").fill("Asha Rao");
  await page.getByLabel("Their email or phone").fill(d.email);
  await page.getByRole("button", { name: "Save store details" }).click();
  await expect(page.getByText("Store details saved.")).toBeVisible({ timeout: 25_000 });
}

export async function createAndConfirmPolicies(page: Page, storeId: string): Promise<void> {
  await page.goto(`/dashboard/stores/${storeId}/onboarding?step=5`);
  await page.getByRole("button", { name: "Create my 5 policies" }).click({ timeout: 25_000 });
  await expect(page.getByText(/store policies are published/)).toBeVisible({ timeout: 25_000 });
  await page.getByLabel(/I have read the five policies/).check();
  await page.getByRole("button", { name: "Confirm policies" }).click();
  await expect(page.getByText("You have confirmed your policies.")).toBeVisible({ timeout: 25_000 });
}

/** For tests about other things: opens the store without the checklist, which onboarding and the demo walk through. */
export function openStore(storeId: string): void {
  execFileSync(process.execPath, ["node_modules/tsx/dist/cli.mjs", "tests/e2e/fixtures/open-store.ts", storeId]);
}

/** Puts a product of the seeded coffee shop into the bag, from its page. */
export async function addDemoProduct(page: Page, slug: string, choose?: string): Promise<void> {
  await page.goto(storeUrl("demo", `/products/${slug}`));
  if (choose) await page.getByRole("radio", { name: new RegExp(choose) }).locator("..").click();
  await page.getByRole("main").getByRole("button", { name: "Add to bag" }).first().click();
  await expect(page.getByRole("status").filter({ hasText: "Added to bag" })).toBeVisible({ timeout: 25_000 });
}
