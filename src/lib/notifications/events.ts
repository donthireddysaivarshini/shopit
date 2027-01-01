/**
 * The fixed list of store emails with their first texts (SHIPPING_AND_NOTIFICATION §11, 14).
 * No database here: the settings page, the order service and the sender all read this list.
 */
export const VARIABLES = {
  customer_first_name: "First name", store_name: "Name of your store", order_number: "Order number", order_total: "Total of the order", courier: "Courier", tracking_number: "Tracking number", refund_amount: "Amount sent back", reason: "Reason or message",
} as const;
export type Variable = keyof typeof VARIABLES;
export type Vars = Record<Variable, string>;

type Def = {
  label: string; audience: "CUSTOMER" | "MERCHANT";
  /** The merchant may switch it off. */
  optional?: true;
  /** Waits, and is dropped when the matter has settled by then. */
  delayMinutes?: number;
  subject: string; body: string; button: string;
  /** Shows the items and amounts. */
  withItems?: true;
};
const HELLO = "Hi {{customer_first_name}},\n\n";

export const STORE_EMAILS = {
  ORDER_CONFIRMED: { label: "Order confirmed", audience: "CUSTOMER", subject: "Order {{order_number}} is confirmed", body: `${HELLO}Thank you for your order. We are getting it ready and write again when it is on its way.`, button: "See your order", withItems: true },
  PAYMENT_FAILED: { label: "Payment did not work", audience: "CUSTOMER", optional: true, delayMinutes: 10, subject: "Your payment for order {{order_number}} did not go through", body: `${HELLO}Your payment of {{order_total}} did not go through. We hold your items for a short time, so you can try again.`, button: "Pay now" },
  ORDER_EXPIRED: { label: "Order not paid in time", audience: "CUSTOMER", optional: true, subject: "Order {{order_number}} was not paid", body: `${HELLO}Your order was not paid in time, so we closed it. You were not charged. If money was taken, it is sent back.`, button: "See the order" },
  ORDER_SHIPPED: { label: "Parcel on its way", audience: "CUSTOMER", subject: "Order {{order_number}} is on its way", body: `${HELLO}Your parcel is on its way with {{courier}}. Tracking number: {{tracking_number}}`, button: "Track your order" },
  ORDER_READY: { label: "Ready to collect", audience: "CUSTOMER", optional: true, subject: "Order {{order_number}} is ready", body: `${HELLO}Your order is ready. You can collect it now.`, button: "See your order" },
  OUT_FOR_DELIVERY: { label: "Out for delivery", audience: "CUSTOMER", optional: true, subject: "Order {{order_number}} arrives today", body: `${HELLO}Your parcel is out for delivery with {{courier}}.`, button: "Track your order" },
  DELIVERY_FAILED: { label: "Delivery did not work", audience: "CUSTOMER", optional: true, subject: "We could not deliver order {{order_number}}", body: `${HELLO}{{courier}} tried to deliver your parcel, but it did not work. They usually try again on the next day. Please keep your phone near.`, button: "Track your order" },
  ORDER_DELIVERED: { label: "Delivered", audience: "CUSTOMER", optional: true, subject: "Order {{order_number}} was delivered", body: `${HELLO}Your parcel was delivered. We hope you like it.`, button: "See your order" },
  ORDER_CANCELLED: { label: "Order cancelled", audience: "CUSTOMER", subject: "Order {{order_number}} was cancelled", body: `${HELLO}Your order was cancelled. {{reason}}\n\nIf you paid already, we write again when your money is on its way.`, button: "See the order" },
  REFUND_STARTED: { label: "Refund started", audience: "CUSTOMER", optional: true, delayMinutes: 10, subject: "Your refund for order {{order_number}} has started", body: `${HELLO}We asked our payment service to send back {{refund_amount}}. We write again when it is done.`, button: "See the order" },
  REFUND_COMPLETED: { label: "Refund done", audience: "CUSTOMER", subject: "{{refund_amount}} is on its way back to you", body: `${HELLO}We sent back {{refund_amount}} for order {{order_number}}. Your bank may need 5 to 7 days to show it.`, button: "See the order" },
  RETURN_REQUESTED: { label: "Return requested", audience: "CUSTOMER", subject: "We got your return request for order {{order_number}}", body: `${HELLO}We got your request and answer soon. Please keep the items until then.`, button: "See your request" },
  RETURN_APPROVED: { label: "Return approved", audience: "CUSTOMER", subject: "Your return for order {{order_number}} is approved", body: `${HELLO}Your return is approved. {{reason}}`, button: "See your return" },
  RETURN_REJECTED: { label: "Return declined", audience: "CUSTOMER", subject: "Your return for order {{order_number}}", body: `${HELLO}We could not accept your return. {{reason}}`, button: "See your return" },
  RETURN_RECEIVED: { label: "Return arrived", audience: "CUSTOMER", subject: "Your return for order {{order_number}} arrived", body: `${HELLO}Your items arrived at our shop. We finish your return now.`, button: "See your return" },
  PROBLEM_REPORTED: { label: "Problem reported", audience: "CUSTOMER", subject: "We got your report for order {{order_number}}", body: `${HELLO}We got your report and look at it. We answer soon. Please keep the item and its packaging until then.`, button: "See your report" },
  PROBLEM_ANSWERED: { label: "Answer to a reported problem", audience: "CUSTOMER", subject: "News about your report for order {{order_number}}", body: `${HELLO}{{reason}}`, button: "See your report" },
  PRODUCT_AVAILABLE: { label: "Product can be bought", audience: "CUSTOMER", subject: "{{reason}} is here", body: "Hello,\n\nYou asked us to tell you when {{reason}} can be bought. Now it can.\n\nThis is the only email about it.", button: "See the product" },

  MERCHANT_NEW_ORDER: { label: "New order", audience: "MERCHANT", optional: true, subject: "New order {{order_number}}: {{order_total}}", body: "You have a new order.", button: "Open the order", withItems: true },
  MERCHANT_ORDER_CANCELLED: { label: "Customer cancelled an order", audience: "MERCHANT", subject: "Order {{order_number}} was cancelled by the customer", body: "The customer cancelled this order. {{reason}}", button: "Open the order" },
  MERCHANT_RETURN_REQUESTED: { label: "Return requested", audience: "MERCHANT", subject: "Return requested for order {{order_number}}", body: "A customer wants to return something. {{reason}}", button: "Open the returns" },
  MERCHANT_PROBLEM_REPORTED: { label: "Damaged or wrong item reported", audience: "MERCHANT", subject: "Problem reported for order {{order_number}}", body: "A customer reported a problem. {{reason}}", button: "Open the reports" },
  MERCHANT_REFUND_FAILED: { label: "Refund failed", audience: "MERCHANT", subject: "The refund for order {{order_number}} failed", body: "Your payment provider could not send back {{refund_amount}}. {{reason}}", button: "Open the order" },
  MERCHANT_STOCK_SHORTFALL: { label: "Paid, but stock is missing", audience: "MERCHANT", subject: "Order {{order_number}} is paid, but stock is missing", body: "There is not enough stock for every item of this order. Add stock and confirm it, or cancel it.", button: "Open the order" },
  MERCHANT_DELIVERY_FAILED: { label: "Delivery did not work", audience: "MERCHANT", optional: true, subject: "Order {{order_number}} could not be delivered", body: "{{courier}} could not deliver the parcel {{tracking_number}}. Couriers often want an answer within 24 hours, or they send it back. Please look into your courier account.", button: "Open the order" },
  MERCHANT_RTO: { label: "Parcel comes back", audience: "MERCHANT", optional: true, subject: "The parcel of order {{order_number}} is coming back", body: "{{courier}} is sending the parcel {{tracking_number}} back to you, or it has arrived. Send it again, or cancel the order.", button: "Open the order" },
  MERCHANT_LOW_STOCK: { label: "Little stock left", audience: "MERCHANT", optional: true, subject: "Little stock left in {{store_name}}", body: "These products reached their limit since yesterday:\n\n{{reason}}", button: "Open the stock" },
  MERCHANT_REVIEW: { label: "New review", audience: "MERCHANT", optional: true, subject: "New review for {{store_name}}", body: "{{reason}}", button: "Open the reviews" },
  MERCHANT_CONTACT: { label: "Message from the contact page", audience: "MERCHANT", optional: true, subject: "New message for {{store_name}}", body: "{{reason}}", button: "Open the messages" },
} as const satisfies Record<string, Def>;

export type StoreEmailType = keyof typeof STORE_EMAILS;
export const isStoreEmail = (type: string): type is StoreEmailType => type in STORE_EMAILS;
export const storeEmail = (type: StoreEmailType): Def => STORE_EMAILS[type];

/** Which emails a step of an order causes, and what each one is about. The reference makes it single (§13). */
export function emailsOf(event: { type: string; toStatus?: string | null; actorType?: string; metadata?: unknown }): { type: StoreEmailType; ref: "ORDER" | string }[] {
  const meta = (event.metadata ?? {}) as { shipmentId?: string; status?: string; direction?: string; refundId?: string; returnRequestId?: string; problemReportId?: string; method?: string; pickup?: boolean };
  const parcel = meta.shipmentId ?? "";
  if (event.toStatus === "CONFIRMED") return [{ type: "ORDER_CONFIRMED", ref: "ORDER" }, { type: "MERCHANT_NEW_ORDER", ref: "ORDER" }];
  switch (event.type) {
    case "PAYMENT_FAILED": return [{ type: "PAYMENT_FAILED", ref: "ORDER" }];
    case "PAYMENT_EXPIRED": return [{ type: "ORDER_EXPIRED", ref: "ORDER" }];
    case "STOCK_SHORTFALL": return [{ type: "MERCHANT_STOCK_SHORTFALL", ref: "ORDER" }];
    case "CANCELLED": return [{ type: "ORDER_CANCELLED", ref: "ORDER" }, ...(event.actorType === "CUSTOMER" ? [{ type: "MERCHANT_ORDER_CANCELLED" as const, ref: "ORDER" }] : [])];
    case "REFUND_INITIATED": return meta.method === "GATEWAY" ? [{ type: "REFUND_STARTED", ref: meta.refundId! }] : [];
    case "REFUNDED": return [{ type: "REFUND_COMPLETED", ref: meta.refundId! }];
    case "REFUND_FAILED": return [{ type: "MERCHANT_REFUND_FAILED", ref: meta.refundId! }];
    case "RETURN_REQUESTED": return [{ type: "RETURN_REQUESTED", ref: meta.returnRequestId! }, { type: "MERCHANT_RETURN_REQUESTED", ref: meta.returnRequestId! }];
    case "PROBLEM_REPORTED": return [{ type: "PROBLEM_REPORTED", ref: meta.problemReportId! }, { type: "MERCHANT_PROBLEM_REPORTED", ref: meta.problemReportId! }];
    // One report can be answered twice: accepted, then solved.
    case "PROBLEM_ANSWERED": return [{ type: "PROBLEM_ANSWERED", ref: `${meta.problemReportId!}:${meta.status!}` }];
    case "RETURN_UPDATED": {
      const type = ({ APPROVED: "RETURN_APPROVED", REJECTED: "RETURN_REJECTED", RECEIVED: "RETURN_RECEIVED" } as const)[meta.status ?? ""];
      return type ? [{ type, ref: meta.returnRequestId! }] : [];
    }
    case "SHIPMENT_CREATED": return meta.pickup ? [{ type: "ORDER_READY", ref: parcel }] : [];
    case "TRACKING_UPDATED":
      if (meta.direction === "REVERSE") return [];
      switch (meta.status) {
        case "PICKED_UP": case "IN_TRANSIT": return [{ type: "ORDER_SHIPPED", ref: parcel }];
        case "OUT_FOR_DELIVERY": return [{ type: "OUT_FOR_DELIVERY", ref: parcel }];
        case "UNDELIVERED": return [{ type: "DELIVERY_FAILED", ref: parcel }, { type: "MERCHANT_DELIVERY_FAILED", ref: parcel }];
        case "DELIVERED": return [{ type: "ORDER_DELIVERED", ref: parcel }];
        case "RTO_INITIATED": case "RTO_DELIVERED": return [{ type: "MERCHANT_RTO", ref: parcel }];
      }
  }
  return [];
}

const MARK = /\{\{\s*(\w+)\s*\}\}/g;
export const unknownVariables = (text: string): string[] => [...new Set([...text.matchAll(MARK)].map((m) => m[1]).filter((name) => !(name in VARIABLES)))];
/** An empty value also takes the spaces before it, so no hole stays in the sentence. */
export const fillVariables = (text: string, vars: Vars): string => text.replace(/([ \t]*)\{\{\s*(\w+)\s*\}\}/g, (_, space: string, name: string) => (vars[name as Variable] ? space + vars[name as Variable] : "")).trim();
