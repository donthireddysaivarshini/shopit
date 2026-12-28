import { describe, expect, it } from "vitest";
import { buildStorePromises } from "@/lib/store-promises";
import { SECTION_REGISTRY } from "@/templates/core/registry";
import { FASHION_DEFAULT_THEME_DOCUMENT } from "@/templates/fashion/preset";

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

  it("the built-in fashion content makes no claim about shipping, exchange, payment or quality", () => {
    const text = JSON.stringify([FASHION_DEFAULT_THEME_DOCUMENT, Object.values(SECTION_REGISTRY).map((d) => d.defaultSettings)]);
    expect(text).not.toMatch(/shipping|exchange|dispatch|cash on delivery|upi|small batches|breathable|authentic/i);
  });
});
