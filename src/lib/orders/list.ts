import type { Prisma } from "@/generated/prisma/client";
import { normalizeIndianPhone } from "@/lib/gstin";

/** Tabs and filters of the order list; the export uses the same (MERCHANT_DASHBOARD §9.1). */
export const ORDER_TABS = [
  { key: "ALL", label: "All" }, { key: "TO_CONFIRM", label: "To confirm" }, { key: "TO_PACK", label: "To pack" }, { key: "SHIPPED", label: "Shipped" },
  { key: "NEEDS_REFUND", label: "Needs refund" }, { key: "CANCELLED", label: "Cancelled" },
] as const;
type TabKey = (typeof ORDER_TABS)[number]["key"];

export const ORDER_FILTERS = {
  status: ["PENDING_PAYMENT", "PAID", "CONFIRMED", "READY_TO_SHIP", "SHIPPED", "DELIVERED", "RETURN_REQUESTED", "RETURNED", "CANCELLED", "FAILED"],
  method: ["RAZORPAY", "PHONEPE", "COD", "MANUAL"],
  source: ["STOREFRONT", "WHATSAPP", "MANUAL"],
} as const;

export type OrderFilter = { tab: TabKey; q: string; from: string; to: string; status: string; method: string; source: string };
type Raw = Record<string, string | string[] | undefined>;

/** Unknown values are dropped, never passed to the database. */
export function readOrderFilter(raw: Raw): OrderFilter {
  const text = (key: string) => (typeof raw[key] === "string" ? (raw[key] as string).trim() : "");
  const date = (key: string) => (/^\d{4}-\d{2}-\d{2}$/.test(text(key)) && !Number.isNaN(Date.parse(text(key))) ? text(key) : "");
  const pick = (key: keyof typeof ORDER_FILTERS) => ((ORDER_FILTERS[key] as readonly string[]).includes(text(key).toUpperCase()) ? text(key).toUpperCase() : "");
  return { tab: ORDER_TABS.find((t) => t.key === text("tab").toUpperCase())?.key ?? "ALL", q: text("q").slice(0, 100), from: date("from"), to: date("to"), status: pick("status"), method: pick("method"), source: pick("source") };
}

export const filterQuery = (filter: OrderFilter, more: Record<string, string> = {}): string => new URLSearchParams(Object.entries({ ...filter, ...more }).filter(([k, v]) => v !== "" && !(k === "tab" && v === "ALL"))).toString();

/** Days as they are in India. */
export const dayRange = (from: string, to: string) => ({ ...(from ? { gte: new Date(`${from}T00:00:00+05:30`) } : {}), ...(to ? { lt: new Date(new Date(`${to}T00:00:00+05:30`).getTime() + 86_400_000) } : {}) });

const NEEDS_REFUND: Prisma.OrderWhereInput = {
  OR: [
    { status: { in: ["CANCELLED", "FAILED"] }, paymentStatus: { in: ["PAID", "PARTIALLY_REFUNDED", "COD_COLLECTED"] } },
    { payments: { some: { isSurplus: true, status: "SUCCESS", refunds: { none: { status: "PROCESSED" } } } } },
  ],
};
const TAB_RULES: Record<TabKey, Prisma.OrderWhereInput> = {
  ALL: {},
  TO_CONFIRM: { OR: [{ status: "PAID" }, { status: "PENDING_PAYMENT", paymentMethod: "COD" }] },
  TO_PACK: { OR: [{ status: "CONFIRMED" }, { status: "SHIPPED", fulfillmentStatus: { in: ["PARTIALLY_FULFILLED", "RTO"] } }] },
  SHIPPED: { status: { in: ["READY_TO_SHIP", "SHIPPED"] } },
  NEEDS_REFUND,
  CANCELLED: { status: { in: ["CANCELLED", "FAILED"] } },
};

export function orderWhere(storeId: string, filter: OrderFilter): Prisma.OrderWhereInput {
  const { q, from, to, status, method, source } = filter;
  const has = { contains: q, mode: "insensitive" as const };
  const phone = normalizeIndianPhone(q);
  return {
    storeId,
    AND: [
      TAB_RULES[filter.tab],
      status ? { status: status as Prisma.EnumOrderStatusFilter["equals"] } : {},
      method ? { paymentMethod: method } : {},
      source ? { source } : {},
      from || to ? { placedAt: dayRange(from, to) } : {},
      q ? { OR: [{ orderNumber: has }, { customerName: has }, { customerEmail: has }, { customerPhone: { contains: phone ?? q } }, { shipments: { some: { awbNumber: has } } }, { items: { some: { skuSnapshot: has } } }] } : {},
    ],
  };
}
