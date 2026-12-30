import { expect, test } from "@playwright/test";
import { signUp } from "./helpers";

/** Phase 2: AC-AUTH-01, 02, 05, 06 in a real browser. */
test("sign up with a template, change password and email, close and reopen the store", async ({ page, browser }) => {
  test.setTimeout(180_000);
  const run = Date.now();
  const email = `e2e_acc_${run}@test.local`;
  const newEmail = `e2e_acc_new_${run}@test.local`;
  await signUp(page, { name: "Account Merchant", email, password: "First-Pass-123" });

  // A second device is signed in with the same account.
  const other = await (await browser.newContext()).newPage();
  const login = async (p: typeof page, address: string, password: string) => {
    await p.goto("/login");
    await p.getByLabel("Email").fill(address);
    await p.getByLabel("Password").fill(password);
    await p.getByRole("button", { name: "Sign in", exact: true }).click();
  };
  await login(other, email, "First-Pass-123");
  await expect(other).toHaveURL(/\/dashboard/, { timeout: 25_000 });

  await page.goto("/dashboard/account");
  await page.locator("#currentPassword").fill("First-Pass-123");
  await page.locator("#newPassword").fill("Second-Pass-123");
  await page.locator("#confirmPassword").fill("Second-Pass-123");
  await page.getByRole("button", { name: "Update password" }).click();
  await expect(page.getByText(/All other devices were signed out/)).toBeVisible({ timeout: 25_000 });
  await page.goto("/dashboard/account");
  await expect(page.getByRole("heading", { name: "Account security" })).toBeVisible();
  await other.goto("/dashboard/account");
  await expect(other).toHaveURL(/\/login/, { timeout: 25_000 });

  await page.locator("#newEmail").fill(newEmail);
  await page.locator("#emailPassword").fill("Second-Pass-123");
  await page.getByRole("button", { name: "Send code" }).click();
  const code = (await page.getByText(/Dev OTP:/).innerText()).match(/\d{6}/)![0];
  await page.getByLabel("6-digit code").fill(code);
  await page.getByRole("button", { name: "Change email" }).click();
  await expect(page).toHaveURL(/\/login\?email-changed=1/, { timeout: 25_000 });

  await login(page, email, "Second-Pass-123");
  await expect(page.getByText("Email or password is incorrect.")).toBeVisible({ timeout: 25_000 });
  await login(page, newEmail, "Second-Pass-123");
  await expect(page).toHaveURL(/\/dashboard/, { timeout: 25_000 });

  await page.goto("/dashboard/stores/new?template=fashion");
  await page.fill("#name", "Closing Store");
  await page.fill("#subdomain", `e2e-close-${run}`);
  await page.getByLabel(/Start with sample products/).uncheck();
  await page.getByRole("button", { name: "Create store" }).click();
  await page.waitForURL(/\/dashboard\/stores\/(?!new)[^/]+$/, { timeout: 25_000 });
  await page.goto(`${page.url()}/settings`);
  await page.getByLabel(/Type the store name/).fill("Closing Store");
  await page.getByLabel("Your password").fill("Second-Pass-123");
  await page.getByRole("button", { name: "Close store" }).click();
  await expect(page.getByText(/This store is closed/)).toBeVisible({ timeout: 25_000 });
  await page.getByRole("button", { name: "Reopen store" }).click();
  await expect(page.getByRole("button", { name: "Close store" })).toBeVisible({ timeout: 25_000 });
});

test("signing up again with a registered address shows the same page", async ({ page }) => {
  await page.goto("/signup");
  await page.fill("#name", "Someone");
  await page.fill("#email", "demo@shopit.app");
  await page.fill("#password", "Some-Pass-123");
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/signup\/verify/, { timeout: 25_000 });
  await expect(page.getByText("We sent a message to demo@shopit.app")).toBeVisible();
  await expect(page.getByText(/already/i)).toHaveCount(0);
});
