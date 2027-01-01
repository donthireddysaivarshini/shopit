import type { AftercareProps } from "@/components/storefront/order-aftercare";
import { prisma } from "@/lib/db";
import { isLiveShipment } from "@/lib/orders/states";
import { loadReportable } from "@/lib/orders/problems";
import { termsOf } from "@/lib/orders/return-terms";
import { loadReturnable } from "@/lib/orders/returns";
import { readCancelSettings, readReturnSettings } from "@/lib/store-settings";
import { storefrontPath } from "@/lib/storefront-url";

/** What this shopper may do now, for the account page and the guest's order page. */
export async function loadAftercare(store: { id: string; settings: unknown }, param: string, orderId: string): Promise<AftercareProps> {
  const [order, returnable, reportable, policy] = await Promise.all([
    prisma.order.findFirstOrThrow({ where: { id: orderId, storeId: store.id }, include: { shipments: true, items: true } }),
    loadReturnable(store.id, orderId, store.settings),
    loadReportable(store.id, orderId, store.settings),
    prisma.policyPage.findFirst({ where: { storeId: store.id, policyType: "RETURNS_REFUNDS", isPublished: true }, select: { slug: true } }),
  ]);
  const day = (d: Date) => d.toLocaleDateString("en-IN", { dateStyle: "medium", timeZone: "Asia/Kolkata" });
  return {
    param, orderId, paid: order.paymentStatus === "PAID", canBuyAgain: order.status !== "PENDING_PAYMENT" && order.items.some((i) => i.productId),
    canCancel: readCancelSettings(store.settings).customerCanCancelUntil !== "NEVER" && ["PENDING_PAYMENT", "PAID", "CONFIRMED"].includes(order.status) && !order.shipments.some((s) => isLiveShipment(s) && s.status !== "PENDING"),
    returnable: returnable.lines.map((l) => ({ ...l, until: day(l.until) })), returnsClosedOn: returnable.closedOn ? day(returnable.closedOn) : null,
    reportable: reportable.map((l) => ({ ...l, until: day(l.until) })), conditions: order.returnConditions,
    // Said only when other things of this store can come back.
    notReturnable: order.items.filter((i) => i.returnTerms && readReturnSettings(store.settings).enabled && termsOf(i, readReturnSettings(store.settings)).returnDays === null).map((i) => i.productNameSnapshot),
    policyHref: policy ? storefrontPath(param, `/policies/${policy.slug}`) : null, cashOrder: order.paymentMethod === "COD",
  };
}
