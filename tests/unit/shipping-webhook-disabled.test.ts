import { describe, expect, it } from "vitest";
import { POST } from "@/app/api/webhooks/shipping/[provider]/[storeId]/route";

describe("Phase 0 Task 0.7: Shipping webhook disabled (Part B B-07)", () => {
  it("rejects unauthenticated shipping webhook POST with 410 Gone", async () => {
    const req = new Request("http://localhost:3000/api/webhooks/shipping/shiprocket/store_1", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ awbNumber: "AWB123", status: "DELIVERED" }),
    });
    const res = await POST(req, { params: Promise.resolve({ provider: "shiprocket", storeId: "store_1" }) });
    expect(res.status).toBe(410);
  });
});
