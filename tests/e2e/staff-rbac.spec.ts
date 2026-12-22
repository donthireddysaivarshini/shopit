import { expect, test } from "@playwright/test";

test("Staff RBAC, invite acceptance, 403 gating, and immediate session revocation (E2E-14)", async ({
  browser,
}) => {
  test.setTimeout(120_000);
  const ts = Date.now();
  const ownerEmail = `e2e_owner_${ts}@test.local`;
  const staffEmail = `e2e_staff_${ts}@test.local`;
  const storeName = `E2E RBAC Store ${ts}`;
  const subdomain = `e2e-rbac-${ts}`;

  const ownerContext = await browser.newContext();
  const staffContext = await browser.newContext();
  const ownerPage = await ownerContext.newPage();
  const staffPage = await staffContext.newPage();

  try {
    // 1. Owner signs up and creates a store
    await ownerPage.goto("/signup");
    await ownerPage.fill("#name", "E2E Owner");
    await ownerPage.fill("#email", ownerEmail);
    await ownerPage.fill("#password", "Password123!");
    await ownerPage.getByRole("button", { name: "Create account" }).click();
    await ownerPage.waitForURL("**/dashboard**", { timeout: 25_000 });

    await ownerPage.goto("/dashboard/stores/new");
    await ownerPage.fill("#name", storeName);
    await ownerPage.fill("#subdomain", subdomain);
    await ownerPage.getByRole("button", { name: "Create store" }).click();
    await ownerPage.waitForURL(/\/dashboard\/stores\/(?!new$)[^/]+$/, { timeout: 25_000 });

    const storeUrl = ownerPage.url();
    const storeId = storeUrl.split("/dashboard/stores/")[1].split("/")[0];

    // 2. Owner invites staff as ORDER_STAFF
    await ownerPage.goto(`/dashboard/stores/${storeId}/staff`);
    await ownerPage.fill("#email", staffEmail);
    await ownerPage.selectOption("#role", "ORDER_STAFF");
    await ownerPage.getByRole("button", { name: "Send invite" }).click();

    const inviteInput = ownerPage.locator('input[readonly][value*="/dashboard/invites/"]');
    await expect(inviteInput).toBeVisible({ timeout: 20_000 });
    const inviteUrl = await inviteInput.inputValue();

    // 3. Staff signs up in separate browser context and accepts invite
    await staffPage.goto("/signup");
    await staffPage.fill("#name", "E2E Staff");
    await staffPage.fill("#email", staffEmail);
    await staffPage.fill("#password", "Password123!");
    await staffPage.getByRole("button", { name: "Create account" }).click();
    await staffPage.waitForURL("**/dashboard**", { timeout: 25_000 });

    await staffPage.goto(inviteUrl);
    await expect(staffPage.getByText(`Join ${storeName}`)).toBeVisible({ timeout: 20_000 });
    await staffPage.getByRole("button", { name: "Accept invitation" }).click();
    await staffPage.waitForURL(`**/dashboard/stores/${storeId}`, { timeout: 25_000 });

    // 4. Verify ORDER_STAFF UI permissions and 403 gating
    await expect(staffPage.locator(`nav[aria-label="Store navigation"] a:has-text("Orders")`)).toBeVisible({
      timeout: 15_000,
    });
    await expect(staffPage.locator(`nav[aria-label="Store navigation"] a:has-text("Billing")`)).toHaveCount(0);

    await staffPage.goto(`/dashboard/stores/${storeId}/orders`);
    await expect(staffPage.getByRole("heading", { name: "Orders" })).toBeVisible({ timeout: 20_000 });

    await staffPage.goto(`/dashboard/stores/${storeId}/billing`);
    await expect(staffPage.getByText("Access denied (403)")).toBeVisible({ timeout: 20_000 });

    // 5. Owner reloads staff list & revokes staff access -> Staff session is invalidated immediately
    await ownerPage.reload();
    ownerPage.once("dialog", (dialog) => dialog.accept());
    await ownerPage.getByRole("button", { name: "Revoke access" }).click({ timeout: 20_000 });
    await expect(ownerPage.getByText(staffEmail)).toHaveCount(0, { timeout: 20_000 });

    // Staff reloads protected page and is forced back to /login due to sessionVersion increment
    await staffPage.goto(`/dashboard/stores/${storeId}/orders`);
    await staffPage.waitForURL("**/login**", { timeout: 25_000 });
    await expect(staffPage.getByRole("heading", { name: "Welcome back" })).toBeVisible({ timeout: 15_000 });
  } finally {
    await ownerContext.close();
    await staffContext.close();
  }
});
