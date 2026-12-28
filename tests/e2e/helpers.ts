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

export async function fillCheckout(page: Page, name: string): Promise<void> {
  await page.getByLabel("Full name").fill(name);
  await page.getByLabel("Email").fill("shopper@example.com");
  await page.getByLabel("Phone").fill("9876543210");
  await page.getByLabel("Address").fill("42 Indiranagar");
  await page.getByLabel("City").fill("Bengaluru");
  await page.getByLabel("Pincode").fill("560038");
}
