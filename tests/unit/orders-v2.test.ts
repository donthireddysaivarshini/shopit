import { describe, expect, it } from "vitest";
import {
  canTransitionOrderStatus,
  escapeCsvCell,
  requiredPermissionForOrderTransition,
  serializeOrdersCsv,
} from "@/lib/orders";

describe("Phase 12 Orders v2 State Machine & Formula-Safe CSV (Unit)", () => {
  it("validates allowed and disallowed order status transitions", () => {
    expect(canTransitionOrderStatus("PAID", "READY_TO_SHIP")).toBe(true);
    expect(canTransitionOrderStatus("READY_TO_SHIP", "SHIPPED")).toBe(true);
    expect(canTransitionOrderStatus("SHIPPED", "DELIVERED")).toBe(true);
    expect(canTransitionOrderStatus("FAILED", "DELIVERED")).toBe(false);
    expect(canTransitionOrderStatus("REFUNDED", "PAID")).toBe(false);
    // Money is never a button (PO-STAT-03).
    expect(canTransitionOrderStatus("PENDING_PAYMENT", "PAID")).toBe(false);
    expect(canTransitionOrderStatus("DELIVERED", "REFUNDED")).toBe(false);

    expect(requiredPermissionForOrderTransition("SHIPPED")).toBe("ORDERS_FULFILL");
    expect(requiredPermissionForOrderTransition("CANCELLED")).toBe("ORDERS_CANCEL_REFUND");
    expect(requiredPermissionForOrderTransition("REFUNDED")).toBe("ORDERS_CANCEL_REFUND");
  });

  it("neutralizes spreadsheet formula injection in CSV export cells", () => {
    expect(escapeCsvCell("=CMD('calc')")).toBe("'=CMD('calc')");
    expect(escapeCsvCell("+1234")).toBe("'+1234");
    expect(escapeCsvCell("-1+1")).toBe("'-1+1");
    expect(escapeCsvCell("@SUM(A1)")).toBe("'@SUM(A1)");
    expect(escapeCsvCell("\t=1")).toBe("'\t=1");
    expect(escapeCsvCell('Hello, "World"')).toBe('"Hello, ""World"""');

    const csv = serializeOrdersCsv([
      {
        orderNumber: "SO-1",
        createdAt: new Date("2026-12-22T00:00:00.000Z"),
        status: "CONFIRMED",
        paymentMethod: "COD",
        paymentStatus: "PENDING",
        source: "WHATSAPP",
        customerName: "=HYPERLINK(\"http://evil\",\"Click\")",
        customerEmail: "a@b.com",
        customerPhone: "+919876543210",
        subtotalInPaise: 50000,
        discountInPaise: 0,
        shippingInPaise: 0,
        codFeeInPaise: 4000,
        totalInPaise: 54000,
        courierName: "Delhivery",
        trackingNumber: "AWB123",
      },
    ]);

    expect(csv).toContain("'=HYPERLINK(");
    expect(csv).toContain("'+919876543210");
  });
});
