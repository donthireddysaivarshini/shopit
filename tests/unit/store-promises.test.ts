import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { buildStorePromises } from "@/lib/store-promises";
import { defaultSettings } from "@/templates/core/document";
import { MANIFESTS } from "@/templates/registry";

describe("Storefront promises follow the settings (C0 N-4, AC-TPL-03)", () => {
  it("promises nothing when nothing is set up", () => {
    expect(
      buildStorePromises({ freeShippingThresholdInPaise: 0, codEnabled: false, onlinePaymentEnabled: false, returnPolicyPublished: false })
    ).toEqual([]);
  });

  it("states only what is switched on", () => {
    const promises = buildStorePromises({
      freeShippingThresholdInPaise: 99900, codEnabled: true, onlinePaymentEnabled: false, returnPolicyPublished: false,
    });
    expect(promises).toHaveLength(2);
    expect(promises[0]).toContain("999");
    expect(promises[1]).toMatch(/cash on delivery/i);
  });

  it.each(Object.values(MANIFESTS).map((m) => [m.key, m] as const))("the built-in content of %s makes no claim about shipping, exchange, payment or quality", (_key, manifest) => {
    // Words only: names of settings such as "showFreeShippingBar" never reach a shopper.
    const words = (value: unknown): string[] =>
      typeof value === "string" ? [value] : value && typeof value === "object" ? Object.values(value).flatMap(words) : [];
    const text = words([manifest.preset(), Object.values(manifest.sections).map((d) => defaultSettings(d.settings))])
      // The title above the store's own policy text is not a claim.
      .filter((word) => word !== "Shipping & returns" && !word.startsWith("shipping_returns"))
      .join("\n");
    expect(text).not.toMatch(/shipping|exchange|dispatch|cash on delivery|upi|small batches|breathable|authentic/i);
  });

  it("no template file states a claim as fixed text", () => {
    const claims = /warranty|quality (tested|checked)|hygienic|freshly prepared|dispatch(ed)? (in|within|today)|pan-india|easy returns|free shipping|100% |authentic|small batch|drop-tested/i;
    const root = "src/templates";
    const offenders = readdirSync(root, { recursive: true, encoding: "utf8" })
      .filter((file) => file.endsWith(".tsx") && claims.test(readFileSync(path.join(root, file), "utf8")));
    expect(offenders).toEqual([]);
  });
});
