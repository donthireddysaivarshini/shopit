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
