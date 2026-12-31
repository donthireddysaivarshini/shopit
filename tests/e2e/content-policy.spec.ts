import { expect, test } from "@playwright/test";
import { openDemoStoreDashboard, storeUrl } from "./helpers";

/**
 * AC-SEC-04: whatever text finds its way into a page, it cannot run as a script. The page is changed on its
 * way to the browser, as if a merchant's or shopper's text had been written into it unprotected: a script, a
 * script with a guessed key, a script from elsewhere, an event handler and a javascript: link.
 */
const PLANTED = `
<script>window.planted = (window.planted || []).concat("inline")</script>
<script nonce="guessed">window.planted = (window.planted || []).concat("guessed key")</script>
<script src="https://evil.example/x.js"></script>
<img src="data:," onerror="window.planted = (window.planted || []).concat('handler')">
<a id="planted-link" href="javascript:window.planted = (window.planted || []).concat('link')">x</a>`;

test("no page class runs a script that was written into it, and our own scripts still run", async ({ page }) => {
  test.setTimeout(240_000);
  let planting = false;
  let reached = false;
  await page.route("https://evil.example/**", (route) => {
    reached = true;
    return route.fulfill({ contentType: "text/javascript", body: `window.planted = (window.planted || []).concat("foreign")` });
  });
  await page.route("**/*", async (route) => {
    const request = route.request();
    if (!planting || request.resourceType() !== "document" || request.frame() !== page.mainFrame()) return route.fallback();
    const response = await route.fetch();
    return route.fulfill({ response, body: (await response.text()).replace(/<body([^>]*)>/, `<body$1>${PLANTED}`) });
  });
  const blocked: string[] = [];
  page.on("console", (m) => m.type() === "error" && /Content Security Policy|Refused to/.test(m.text()) && blocked.push(m.text()));

  const visit = async (url: string) => {
    // As it is: nothing of our own is refused, and the page comes to life.
    [planting, blocked.length] = [false, 0];
    await page.goto(url, { timeout: 60_000 });
    await page.waitForTimeout(1_500);
    expect(blocked, `${url}: a script of our own was refused`).toEqual([]);
    planting = true;
    await page.goto(url, { timeout: 60_000 });
    await expect(page.locator("#planted-link"), url).toBeAttached();
    await page.locator("#planted-link").dispatchEvent("click");
    await page.waitForTimeout(1_000);
    expect(await page.evaluate(() => (window as unknown as { planted?: string[] }).planted ?? []), url).toEqual([]);
    expect(blocked.length, `${url}: the browser refused the planted scripts`).toBeGreaterThanOrEqual(4);
    expect(reached, url).toBe(false);
    planting = false;
  };
  for (const url of ["/", "/pricing", "/login", "/admin/login", storeUrl("demo"), storeUrl("demo-fashion"), storeUrl("demo-fashion", "/products/embroidered-festive-kurta"), storeUrl("demo-fashion", "/cart"), storeUrl("demo-fashion", "/account/login"), storeUrl("demo-fashion", "/track")]) await visit(url);
  const storeId = await openDemoStoreDashboard(page);
  for (const path of [`/dashboard/stores/${storeId}`, `/preview/${storeId}`]) await visit(path);
});
