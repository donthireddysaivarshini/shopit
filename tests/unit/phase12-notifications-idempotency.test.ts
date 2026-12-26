import { describe, expect, it } from "vitest";
import {
  buildNotificationIdempotencyKey,
  shouldSendNotification,
} from "@/lib/notifications/idempotency";

describe("Phase 12: Notification idempotency & suppression (AC-NOT-01)", () => {
  it("builds deterministic keys scoped by store, event, entity, channel, and recipient", () => {
    const k1 = buildNotificationIdempotencyKey({
      storeId: "store_a",
      eventType: "ORDER_CONFIRMED",
      entityId: "ord_1",
      channel: "EMAIL",
      recipient: " Buyer@Example.com ",
    });
    const k2 = buildNotificationIdempotencyKey({
      storeId: "store_a",
      eventType: "order_confirmed",
      entityId: "ord_1",
      channel: "EMAIL",
      recipient: "buyer@example.com",
    });
    const k3 = buildNotificationIdempotencyKey({
      storeId: "store_b",
      eventType: "ORDER_CONFIRMED",
      entityId: "ord_1",
      channel: "EMAIL",
      recipient: "buyer@example.com",
    });

    expect(k1).toBe(k2);
    expect(k1).not.toBe(k3);
  });

  it("blocks duplicate sends and honors marketing unsubscribe without blocking transactional mail", () => {
    expect(shouldSendNotification({ isMarketing: false, unsubscribed: true, alreadySent: false })).toEqual({
      send: true,
    });
    expect(shouldSendNotification({ isMarketing: true, unsubscribed: true, alreadySent: false })).toEqual({
      send: false,
      reason: "UNSUBSCRIBED",
    });
    expect(shouldSendNotification({ isMarketing: false, unsubscribed: false, alreadySent: true })).toEqual({
      send: false,
      reason: "ALREADY_SENT",
    });
  });
});
