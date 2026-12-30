export type OrderStatusKey =
  | "PENDING_PAYMENT"
  | "PAID"
  | "CONFIRMED"
  | "READY_TO_SHIP"
  | "SHIPPED"
  | "FULFILLED"
  | "DELIVERED"
  | "RETURN_REQUESTED"
  | "RETURNED"
  | "REFUNDED"
  | "CANCELLED"
  | "FAILED";

export const ORDER_STATUS_TABS: Array<{ key: string; label: string }> = [
  { key: "ALL", label: "All" },
  { key: "PENDING_PAYMENT", label: "Pending" },
  { key: "PAID", label: "Paid" },
  { key: "CONFIRMED", label: "Confirmed" },
  { key: "READY_TO_SHIP", label: "Ready to ship" },
  { key: "SHIPPED", label: "Shipped" },
  { key: "DELIVERED", label: "Delivered" },
  { key: "CANCELLED", label: "Cancelled" },
  { key: "REFUNDED", label: "Refunded" },
];

/** Money states are not here: they follow from payments and refunds, never from a button (PO-STAT-03). */
export const ALLOWED_ORDER_TRANSITIONS: Record<OrderStatusKey, ReadonlyArray<OrderStatusKey>> = {
  PENDING_PAYMENT: ["CONFIRMED", "CANCELLED"],
  PAID: ["CONFIRMED", "READY_TO_SHIP", "FULFILLED", "SHIPPED", "CANCELLED"],
  CONFIRMED: ["READY_TO_SHIP", "FULFILLED", "SHIPPED", "CANCELLED"],
  READY_TO_SHIP: ["SHIPPED", "FULFILLED", "CANCELLED"],
  SHIPPED: ["DELIVERED", "RETURN_REQUESTED"],
  FULFILLED: ["DELIVERED", "RETURN_REQUESTED"],
  DELIVERED: ["RETURN_REQUESTED"],
  RETURN_REQUESTED: ["RETURNED", "DELIVERED"],
  RETURNED: [],
  REFUNDED: [],
  CANCELLED: [],
  FAILED: [],
};

export function canTransitionOrderStatus(from: string, to: string): boolean {
  const allowed = ALLOWED_ORDER_TRANSITIONS[from as OrderStatusKey];
  if (!allowed) return false;
  return allowed.includes(to as OrderStatusKey);
}

export function requiredPermissionForOrderTransition(
  to: OrderStatusKey
): "ORDERS_FULFILL" | "ORDERS_CANCEL_REFUND" {
  if (to === "CANCELLED" || to === "REFUNDED" || to === "RETURNED") {
    return "ORDERS_CANCEL_REFUND";
  }
  return "ORDERS_FULFILL";
}

/**
 * Formula-safe CSV cell escaping (prevents Excel/Sheets formula injection via =, +, -, @, \t, \r).
 */
export function escapeCsvCell(raw: unknown): string {
  let str = raw === null || raw === undefined ? "" : String(raw);
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export type OrderCsvRow = {
  orderNumber: string;
  createdAt: Date;
  status: string;
  paymentMethod: string;
  paymentStatus: string;
  source: string;
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  subtotalInPaise: number;
  discountInPaise: number;
  shippingInPaise: number;
  codFeeInPaise: number;
  totalInPaise: number;
  courierName: string | null;
  trackingNumber: string | null;
};

export function serializeOrdersCsv(rows: OrderCsvRow[]): string {
  const headers = [
    "Order Number",
    "Date (ISO)",
    "Status",
    "Payment Method",
    "Payment Status",
    "Source",
    "Customer Name",
    "Customer Email",
    "Customer Phone",
    "Subtotal (INR)",
    "Discount (INR)",
    "Shipping (INR)",
    "COD Fee (INR)",
    "Total (INR)",
    "Courier",
    "Tracking Number",
  ];

  const lines = [headers.map(escapeCsvCell).join(",")];
  for (const r of rows) {
    lines.push(
      [
        r.orderNumber,
        r.createdAt.toISOString(),
        r.status,
        r.paymentMethod,
        r.paymentStatus,
        r.source,
        r.customerName,
        r.customerEmail,
        r.customerPhone,
        (r.subtotalInPaise / 100).toFixed(2),
        (r.discountInPaise / 100).toFixed(2),
        (r.shippingInPaise / 100).toFixed(2),
        (r.codFeeInPaise / 100).toFixed(2),
        (r.totalInPaise / 100).toFixed(2),
        r.courierName ?? "",
        r.trackingNumber ?? "",
      ]
        .map(escapeCsvCell)
        .join(",")
    );
  }
  return lines.join("\n");
}
