import { describe, expect, it, vi } from "vitest";

const orderFindFirstMock = vi.hoisted(() => vi.fn());
const shopperMock = vi.hoisted(() => vi.fn(async () => null));

vi.mock("@/lib/db", () => ({
  prisma: {
    order: { findFirst: orderFindFirstMock },
  },
}));
vi.mock("@/lib/store-resolution", () => ({
  getStoreByParam: vi.fn(async () => ({ id: "store_1", subdomain: "demo" })),
}));
vi.mock("@/lib/shopper-auth", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/shopper-auth")>();
  return {
    ...actual,
    getAuthenticatedShopper: shopperMock,
  };
});
vi.mock("@/lib/gst/invoices", () => ({
  buildInvoicePdfBuffer: vi.fn(async () => ({ pdf: Buffer.from("PDF"), filename: "inv.pdf" })),
}));

import { GET } from "@/app/api/storefront/[subdomain]/orders/[orderId]/invoice/route";
import { signOrderAccessToken } from "@/lib/shopper-auth";

describe("Phase 0 Task 0.10: Storefront Invoice Auth & Paid Guard (Part B B-02)", () => {
  it("returns 401 when unauthenticated and no order access token is provided", async () => {
    const res = await GET(new Request("http://localhost:3000/api/storefront/demo/orders/ord_1/invoice"), {
      params: Promise.resolve({ subdomain: "demo", orderId: "ord_1" }),
    });
    expect(res.status).toBe(401);
  });

  it("returns 404 when order is unpaid (PENDING_PAYMENT) even with valid token", async () => {
    orderFindFirstMock.mockResolvedValueOnce({
      id: "ord_1",
      status: "PENDING_PAYMENT",
      paymentStatus: "PENDING",
      customerId: null,
    });
    const token = signOrderAccessToken("ord_1", "store_1");
    const res = await GET(
      new Request(`http://localhost:3000/api/storefront/demo/orders/ord_1/invoice?token=${token}`),
      { params: Promise.resolve({ subdomain: "demo", orderId: "ord_1" }) }
    );
    expect(res.status).toBe(404);
  });
});
