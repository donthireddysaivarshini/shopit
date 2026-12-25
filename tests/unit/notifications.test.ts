import { describe, expect, it } from "vitest";
import { renderNotificationTemplate } from "@/lib/notifications/channels";

describe("Phase 16 Notification Template Interpolation (Unit)", () => {
  it("renders variables and strips missing placeholders cleanly", () => {
    const out = renderNotificationTemplate("Hi {{customerName}}, order {{orderNumber}} ({{missing}}) is ready!", {
      customerName: "Asha",
      orderNumber: "SO-100",
    });
    expect(out).toBe("Hi Asha, order SO-100 () is ready!");
  });
});
