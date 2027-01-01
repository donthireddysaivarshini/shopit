import { describe, expect, it, vi } from "vitest";

const findManyMock = vi.hoisted(() => vi.fn(async () => [] as Array<Record<string, unknown>>));
vi.mock("@/lib/db", () => ({ prisma: { merchantIntegration: { findMany: findManyMock } } }));

import { getStoreCheckoutPaymentOptions } from "@/lib/payments/integrations";

describe("Ways to pay at the checkout (B-03, B-04, B-05, AC-PAY-08)", () => {
  const options = async (rows: Array<Record<string, unknown>>) => {
    findManyMock.mockResolvedValueOnce(rows.map((r) => ({ credentialsEnc: "sealed", ...r })));
    return getStoreCheckoutPaymentOptions("store_1", 100000);
  };

  it("offers nothing when nothing is connected, and never asks for Cashfree", async () => {
    expect(await options([])).toEqual([]);
    expect(findManyMock).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ provider: { in: ["RAZORPAY", "PHONEPE", "COD", "MOCK"] } }) }));
  });

  it("hides a provider that refused the keys, says when it is test mode, and keeps cash last", async () => {
    const found = await options([
      { provider: "COD", settings: { feeInPaise: 4050 } }, { provider: "PHONEPE", isTestMode: false, lastTestStatus: "ERROR" }, { provider: "RAZORPAY", isTestMode: true, lastTestStatus: "OK" },
    ]);
    expect(found.map((o) => o.provider)).toEqual(["RAZORPAY", "COD"]);
    expect(found[0].description).toMatch(/Test mode/);
    expect(found[1].description).toContain("₹40.50");
  });
});
