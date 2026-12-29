import { describe, expect, it } from "vitest";
import { chargesByRate, computeTotals, missingForFreeShipping, shareOut, shippingFor, splitTax, type ShippingSettings, type TotalsLine } from "@/lib/checkout/totals";
import { evaluateDiscount, describeDiscount, type DiscountRule } from "@/lib/discounts/evaluator";
import { gstRateFor, readTaxChoice, taxChoiceValue } from "@/lib/gst/tax-rules";

const NOW = new Date("2026-12-29T06:00:00Z");
const FREE: ShippingSettings = { flatInPaise: 0, freeFromInPaise: 0, rules: [] };
const apparel = { taxClassKey: "APPAREL", gstRatePercent: null };
const flat = (r: number | null) => ({ taxClassKey: null, gstRatePercent: r });
const line = (unitPriceInPaise: number, quantity = 1, tax: TotalsLine["tax"] = apparel): TotalsLine => ({ unitPriceInPaise, quantity, tax, discountable: true });
const seller = { chargesGst: true, stateCode: "29", defaultTax: flat(null) };
const run = (lines: TotalsLine[], over: Partial<Parameters<typeof computeTotals>[0]> = {}) => computeTotals({ lines, discountInPaise: 0, shipping: FREE, codFeeInPaise: 0, seller, at: NOW, ...over });

describe("Totals and GST (AC-CHK-01, AC-GST-02, QA-51)", () => {
  it.each([
    ["T1 T2", [line(199900)], 0, [[5, 199900, 9519]]],
    ["T3", [line(250000)], 0, [[5, 250000, 11905]]],
    ["T4", [line(399900)], 0, [[18, 399900, 61002]]],
    ["T5", [line(299900)], 60000, [[5, 239900, 11424]]],
    ["T6", [line(299900)], 0, [[18, 299900, 45747]]],
    ["T7", [line(199900, 2)], 39980, [[5, 359820, 17134]]],
    ["T8", [line(199900), line(399900)], 0, [[5, 199900, 9519], [18, 399900, 61002]]],
  ] as const)("%s", (_name, lines, discountInPaise, expected) => {
    const t = run([...lines], { discountInPaise });
    expect(t.lines.map((l) => [l.ratePercent, l.netInPaise, l.taxInPaise])).toEqual(expected);
    expect(t.taxInPaise).toBe(expected.reduce((sum, e) => sum + e[2], 0));
  });

  it("the two worked examples of the specification", () => {
    const one = run([line(105000, 2)], { discountInPaise: 21000 });
    expect([one.totalInPaise, one.taxInPaise, one.lines[0].ratePercent]).toEqual([189000, 9000, 5]);
    expect(splitTax(one.taxInPaise, true)).toEqual({ cgstInPaise: 4500, sgstInPaise: 4500, igstInPaise: 0 });
    const two = run([line(270000)], { discountInPaise: 27000 });
    expect([two.totalInPaise, two.lines[0].ratePercent, splitTax(two.taxInPaise, false).igstInPaise]).toEqual([243000, 5, 11571]);
    expect(splitTax(61003, true)).toEqual({ cgstInPaise: 30501, sgstInPaise: 30502, igstInPaise: 0 });
  });

  it("T9 to T12: no GST number, store default, no choice, earlier dates", () => {
    expect(run([line(199900)], { seller: { ...seller, chargesGst: false } }).taxInPaise).toBe(0);
    expect(run([line(100, 1, flat(null))], { seller: { ...seller, defaultTax: flat(12) } }).lines[0].ratePercent).toBe(12);
    expect(run([line(100000, 1, flat(null))]).lines[0]).toMatchObject({ ratePercent: null, taxInPaise: 0 });
    expect(gstRateFor(apparel, 199900, new Date("2025-09-21T18:29:59Z"))).toBe(12);
    expect(gstRateFor(apparel, 199900, new Date("2025-09-21T18:30:00Z"))).toBe(5);
  });

  it("random bags always add up to the paisa (PO-TAX-02)", () => {
    let seed = 7;
    const next = (max: number) => (seed = (seed * 48271) % 2147483647) % max;
    for (let round = 0; round < 2000; round++) {
      const lines = Array.from({ length: 1 + next(8) }, () => ({ ...line(1 + next(900000), 1 + next(9), [apparel, flat(5), flat(18), flat(0)][next(4)]), discountable: next(4) > 0 }));
      const items = lines.reduce((sum, l) => sum + l.unitPriceInPaise * l.quantity, 0);
      const t = run(lines, { discountInPaise: next(items * 2), shipping: { ...FREE, flatInPaise: next(20000) }, codFeeInPaise: next(5000) });
      expect(t.lines.reduce((sum, l) => sum + l.discountInPaise, 0)).toBe(t.discountInPaise);
      expect(t.totalInPaise).toBe(t.lines.reduce((sum, l) => sum + l.netInPaise, 0) + t.shippingInPaise + t.codFeeInPaise);
      expect(t.lines.every((l, i) => l.netInPaise >= 0 && (lines[i].discountable || l.discountInPaise === 0))).toBe(true);
      const charges = chargesByRate(t.shippingInPaise + t.codFeeInPaise, t.lines);
      expect(charges.reduce((sum, c) => sum + c.amountInPaise, 0)).toBe(t.shippingInPaise + t.codFeeInPaise);
      expect(t.taxInPaise).toBe([...t.lines, ...charges].reduce((sum, l) => sum + l.taxInPaise, 0));
    }
    expect(shareOut(100, [1, 1, 1])).toEqual([34, 33, 33]);
    expect(run([line(1000)], { discountInPaise: 9999 }).totalInPaise).toBe(0);
  });

  it("delivery: discount, rule, free limit, flat charge, in this order; 0 is not a limit", () => {
    const s: ShippingSettings = { flatInPaise: 7900, freeFromInPaise: 99900, rules: [] };
    expect([50000, 99900].map((v) => shippingFor(v, s).chargeInPaise)).toEqual([7900, 0]);
    expect(shippingFor(50000, { ...s, freeFromInPaise: 0 }).chargeInPaise).toBe(7900);
    const ruled = { ...s, rules: [{ minOrderInPaise: 200000, maxOrderInPaise: null, chargeInPaise: 15000, codAllowed: false }] };
    expect(shippingFor(200000, ruled)).toEqual({ chargeInPaise: 15000, codAllowed: false });
    expect(shippingFor(200000, ruled, true).chargeInPaise).toBe(0);
    expect([missingForFreeShipping(50000, s), missingForFreeShipping(99900, s), missingForFreeShipping(1, { ...s, freeFromInPaise: 0 })]).toEqual([49900, null, null]);
    // Free delivery counts the price after the discount.
    expect(run([line(100000)], { discountInPaise: 10000, shipping: s }).shippingInPaise).toBe(7900);
  });

  it("reads a tax choice from a form", () => {
    for (const v of ["", "APPAREL", "0", "18"]) expect(taxChoiceValue(readTaxChoice(v)!)).toBe(v);
    for (const v of ["17", "constructor", "-5"]) expect(readTaxChoice(v)).toBeNull();
  });
});

describe("Discount rules (AC-DISC-01)", () => {
  const rule: DiscountRule = {
    code: "TEN", type: "PERCENT", value: 10, isActive: true, isAutomatic: false, startsAt: null, expiresAt: null, minOrderInPaise: 0, maxDiscountInPaise: null,
    usageLimitTotal: null, usageLimitPerCustomer: null, usageCount: 0, appliesTo: "ALL", customerEligibility: "EVERYONE", targets: [],
  };
  const lines = [{ productId: "a", collectionIds: ["c"], grossInPaise: 60000 }, { productId: "b", collectionIds: [], grossInPaise: 40000 }];
  const guest = { signedIn: false, earlierOrders: 0, earlierUses: 0 };
  const go = (over: Partial<DiscountRule>, who = guest) => evaluateDiscount({ ...rule, ...over }, lines, who, NOW);

  it("amounts, highest amount and chosen products", () => {
    expect(go({})).toMatchObject({ valid: true, amountInPaise: 10000 });
    expect(go({ maxDiscountInPaise: 4000 })).toMatchObject({ amountInPaise: 4000 });
    expect(go({ type: "FIXED", value: 999999 })).toMatchObject({ amountInPaise: 100000 });
    expect(go({ appliesTo: "PRODUCTS", targets: [{ targetType: "PRODUCT", targetId: "b" }] })).toMatchObject({ amountInPaise: 4000, eligible: [false, true] });
    expect(go({ appliesTo: "COLLECTIONS", targets: [{ targetType: "COLLECTION", targetId: "c" }] })).toMatchObject({ amountInPaise: 6000 });
    expect(go({ appliesTo: "PRODUCTS", targets: [{ targetType: "COLLECTION", targetId: "a" }] }).valid).toBe(false);
    expect(go({ type: "FREE_SHIPPING", value: 0 })).toMatchObject({ amountInPaise: 0, freeShipping: true });
  });

  it.each([
    ["off", { isActive: false }], ["not started", { startsAt: new Date(NOW.getTime() + 1) }], ["ended", { expiresAt: NOW }], ["used up", { usageLimitTotal: 5, usageCount: 5 }],
    ["buy x get y", { type: "BUY_X_GET_Y" as const }],
  ])("refuses with the same text: %s", (_name, over) => expect(go(over)).toEqual({ valid: false, error: "This code can't be used on this order." }));

  it("minimum, limit per customer, first order, account", () => {
    expect(go({ minOrderInPaise: 125000 })).toMatchObject({ valid: false, error: expect.stringContaining("250") });
    expect(go({ usageLimitPerCustomer: 1 }, { ...guest, earlierUses: 1 }).valid).toBe(false);
    expect(go({ customerEligibility: "FIRST_ORDER" }, { ...guest, earlierOrders: 1 }).valid).toBe(false);
    expect([go({ customerEligibility: "SIGNED_IN" }).valid, go({ customerEligibility: "SIGNED_IN" }, { ...guest, signedIn: true }).valid]).toEqual([false, true]);
  });

  it("says in words what it does", () => {
    expect(describeDiscount({ ...rule, maxDiscountInPaise: 20000, minOrderInPaise: 99900, usageLimitPerCustomer: 1, expiresAt: new Date("2027-01-31T18:30:00Z") })).toBe(
      "10% off up to ₹200 on orders of ₹999 or more, once per customer, until 31 Jan 2027"
    );
  });
});
