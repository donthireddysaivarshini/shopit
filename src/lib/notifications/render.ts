import type { NotificationLog } from "@/generated/prisma/client";
import { prisma } from "@/lib/db";
import type { EmailMessage } from "@/lib/email/provider";
import { formatPaise } from "@/lib/money";
import { fillVariables, storeEmail, type StoreEmailType, type Vars } from "@/lib/notifications/events";
import { receivingText } from "@/lib/ordering/hours";
import { createOrderAccessToken } from "@/lib/order-access";
import { readNotificationSettings } from "@/lib/store-settings";
import { getAppOrigin, getStorefrontUrl } from "@/lib/storefront-url";
import { getThemeDocument } from "@/lib/themes/store-themes";
import { isSafeMediaUrl } from "@/lib/validation";
import { readableOn } from "@/templates/core/colors";

export type RenderedEmail = Omit<EmailMessage, "to" | "idempotencyKey"> & { html: string };
/** The email is not sent, with the reason for the log. */
export type Rendered = { skip: string } | RenderedEmail;

const esc = (text: string) => text.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const COLOUR = /^#[0-9a-f]{6}$/i;

type Look = { storeName: string; colour: string; logoUrl: string | null; seller: string[]; replyTo: string | null; origin: string; senderName: string };

/** Name, colour and logo as the shop shows them, and who sells (ADR-038). */
async function loadLook(storeId: string): Promise<Look> {
  const store = await prisma.store.findUniqueOrThrow({ where: { id: storeId }, include: { template: { select: { key: true } }, profile: true, taxSettings: true, domains: { where: { type: "CUSTOM", isPrimary: true, status: "VERIFIED", sslStatus: "ACTIVE" }, select: { hostname: true } } } });
  const origin = getStorefrontUrl(store.subdomain, store.domains[0]?.hostname);
  const { settings } = await getThemeDocument(store.id, store.template.key, "PUBLISHED", { cached: false });
  const all = settings as unknown as { colors?: { primary?: string }; brand?: { logo?: { mediaId?: string } | string | null } };
  const colour = all.colors?.primary ?? "#000000";
  const id = typeof all.brand?.logo === "string" ? all.brand.logo : all.brand?.logo?.mediaId;
  const logo = id ? ((await prisma.mediaAsset.findFirst({ where: { id, storeId }, select: { url: true } }))?.url ?? null) : null;
  const own = readNotificationSettings(store.settings);
  const address = (store.profile?.registeredAddress ?? {}) as { addressLine?: string; city?: string; pincode?: string };
  const gstin = store.taxSettings?.gstin || store.profile?.gstin;
  return {
    storeName: store.name, senderName: own.senderName || store.name, replyTo: own.replyTo || store.profile?.supportEmail || null, origin, colour: COLOUR.test(colour) ? colour : "#000000",
    logoUrl: logo && isSafeMediaUrl(logo) ? new URL(logo, origin).toString() : null,
    seller: [`Sold by ${store.taxSettings?.legalName || store.profile?.businessLegalName || store.name}`, [address.addressLine, address.city, address.pincode].filter(Boolean).join(", "), gstin ? `GSTIN ${gstin}` : "", [store.profile?.supportEmail, store.profile?.supportPhone].filter(Boolean).join(", ")].filter(Boolean),
  };
}

type Rows = { left: string; right: string; strong?: boolean }[];

function layout(look: Look, content: { body: string; button: string; url: string; rows: Rows; forMerchant: boolean }): Pick<RenderedEmail, "html" | "text"> {
  const { body, button, url, rows, forMerchant } = content;
  const seller = forMerchant ? ["You get this email because you run this store on Shopit. Change it under Settings, Notifications."] : look.seller;
  const paragraphs = body.split(/\n{2,}/).map((p) => `<p style="margin:0 0 16px">${esc(p).replace(/\n/g, "<br>")}</p>`).join("");
  const table = rows.length > 0 ? `<table role="presentation" width="100%" style="border-collapse:collapse;margin:8px 0 24px">${rows.map((r) => `<tr><td style="padding:8px 0;border-top:1px solid #ddd">${r.strong ? "<strong>" : ""}${esc(r.left)}${r.strong ? "</strong>" : ""}</td><td align="right" style="padding:8px 0;border-top:1px solid #ddd;white-space:nowrap">${r.strong ? "<strong>" : ""}${esc(r.right)}${r.strong ? "</strong>" : ""}</td></tr>`).join("")}</table>` : "";
  const head = look.logoUrl ? `<img src="${esc(look.logoUrl)}" alt="${esc(look.storeName)}" height="40" style="max-height:40px;border:0">` : `<strong style="font-size:20px">${esc(look.storeName)}</strong>`;
  return {
    html: `<!doctype html><html lang="en"><body style="margin:0;background:#f4f4f4;color:#1a1a1a;font-family:Arial,Helvetica,sans-serif;font-size:16px;line-height:1.5"><table role="presentation" width="100%"><tr><td align="center" style="padding:24px 12px"><table role="presentation" width="100%" style="max-width:560px;background:#ffffff"><tr><td style="padding:24px 28px;border-top:4px solid ${look.colour}">${head}</td></tr><tr><td style="padding:4px 28px 28px">${paragraphs}${table}<p style="margin:8px 0 0"><a href="${esc(url)}" style="display:inline-block;padding:12px 22px;background:${look.colour};color:${readableOn(look.colour)};text-decoration:none">${esc(button)}</a></p></td></tr><tr><td style="padding:16px 28px 24px;border-top:1px solid #ddd;color:#555555;font-size:13px">${seller.map(esc).join("<br>")}</td></tr></table></td></tr></table></body></html>`,
    text: [body, ...(rows.length > 0 ? [rows.map((r) => `${r.left}: ${r.right}`).join("\n")] : []), `${button}: ${url}`, `-- \n${seller.join("\n")}`].join("\n\n"),
  };
}

export async function loadTexts(storeId: string, type: StoreEmailType): Promise<{ subject: string; body: string; isOwn: boolean }> {
  const own = await prisma.notificationTemplate.findUnique({ where: { storeId_eventType_channel: { storeId, eventType: type, channel: "EMAIL" } } });
  const { subject, body } = storeEmail(type);
  return own ? { subject: own.subject || subject, body: own.body, isOwn: true } : { subject, body, isOwn: false };
}

const SAMPLE: Vars = { customer_first_name: "Asha", store_name: "", order_number: "SC-10001", order_total: "₹2,499", courier: "India Post", tracking_number: "AB123456", refund_amount: "₹2,499", reason: "A message or reason is shown here." };

/** With made-up values, for the preview and the test email. Unsaved texts can be shown too. */
export async function renderSample(storeId: string, type: StoreEmailType, texts?: { subject: string; body: string }): Promise<RenderedEmail> {
  const [look, saved] = await Promise.all([loadLook(storeId), texts ?? loadTexts(storeId, type)]);
  const def = storeEmail(type);
  const vars = { ...SAMPLE, store_name: look.storeName };
  const rows: Rows = def.withItems ? [{ left: "1 × Cotton kurta (M / Blue)", right: "₹2,499" }, { left: "Total", right: "₹2,499", strong: true }] : [];
  return { subject: fillVariables(saved.subject, vars).replace(/\s+/g, " "), fromName: look.senderName, ...(look.replyTo ? { replyTo: look.replyTo } : {}), ...layout(look, { body: fillVariables(saved.body, vars), button: def.button, url: look.origin, rows, forMerchant: def.audience === "MERCHANT" }) };
}

/** Made at the moment of sending from what is true then. */
export async function renderStoreEmail(log: Pick<NotificationLog, "storeId" | "orderId" | "eventType" | "payload" | "recipient" | "id">): Promise<Rendered> {
  const type = log.eventType as StoreEmailType;
  const storeId = log.storeId!;
  const payload = (log.payload ?? {}) as { ref?: string; test?: boolean; reason?: string; productId?: string };
  if (payload.test) {
    const sample = await renderSample(storeId, type);
    return { ...sample, subject: `[Test] ${sample.subject}` };
  }
  const def = storeEmail(type);
  if (def.optional && (await prisma.notificationSetting.findUnique({ where: { storeId_eventType: { storeId, eventType: type } } }))?.emailEnabled === false) return { skip: "Switched off in the settings." };
  // An address that refuses mail for good is not written to again (§14).
  if (await prisma.notificationLog.count({ where: { storeId, recipient: log.recipient, status: { in: ["BOUNCED", "COMPLAINED"] }, id: { not: log.id } } })) return { skip: "Earlier emails to this address came back or were reported." };

  const product = type === "PRODUCT_AVAILABLE" ? await prisma.product.findFirst({ where: { id: payload.productId ?? "", storeId, status: "ACTIVE", isActive: true, deletedAt: null }, select: { name: true, slug: true } }) : null;
  if (type === "PRODUCT_AVAILABLE" && !product) return { skip: "The product is no longer in the shop." };

  const forMerchant = def.audience === "MERCHANT";
  const [look, texts, order] = await Promise.all([loadLook(storeId), loadTexts(storeId, type), log.orderId ? prisma.order.findFirst({ where: { id: log.orderId, storeId }, include: { items: { orderBy: { id: "asc" } } } }) : null]);
  const dashboard = `${getAppOrigin()}/dashboard/stores/${storeId}`;
  if (log.orderId && !order) return { skip: "The order does not exist any more." };
  if (type === "ORDER_DELIVERED" && order?.fulfilmentType === "PICKUP") return { skip: "The customer collected the order." };
  if (type === "PAYMENT_FAILED" && order?.status !== "PENDING_PAYMENT") return { skip: "The order was paid or closed in the meantime." };
  const byRef = payload.ref && payload.ref !== "ORDER" ? payload.ref : null;
  const refund = byRef && /REFUND/.test(type) ? await prisma.refund.findFirst({ where: { id: byRef, storeId } }) : null;
  if (type === "REFUND_STARTED" && refund?.status !== "PENDING") return { skip: "The refund was finished in the meantime." };
  const parcel = byRef && !refund ? await prisma.shipment.findFirst({ where: { id: byRef, storeId } }) : null;
  const request = byRef && /RETURN/.test(type) ? await prisma.returnRequest.findFirst({ where: { id: byRef, storeId } }) : null;
  // The words the merchant wrote for this step.
  const step = request && !forMerchant && type !== "RETURN_REQUESTED" ? (await prisma.orderEvent.findMany({ where: { orderId: order!.id, type: "RETURN_UPDATED" }, orderBy: { createdAt: "desc" } })).find((e) => (e.metadata as { returnRequestId?: string; status?: string } | null)?.returnRequestId === byRef && `RETURN_${(e.metadata as { status?: string }).status}` === type) : null;
  const [reportId, reportStatus] = byRef && /PROBLEM/.test(type) ? byRef.split(":") : [];
  const report = reportId ? await prisma.orderEvent.findFirst({ where: { orderId: order!.id, storeId, type: type === "PROBLEM_ANSWERED" ? "PROBLEM_ANSWERED" : "PROBLEM_REPORTED", AND: [{ metadata: { path: ["problemReportId"], equals: reportId } }, ...(reportStatus ? [{ metadata: { path: ["status"], equals: reportStatus } }] : [])] }, select: { message: true } }) : null;
  const reason = product?.name ?? payload.reason ?? (report ? report.message : step ? step.message.replace(/^[^.]*\.\s*/, "") : request ? [request.reason, request.notes].filter(Boolean).join(": ") : /CANCELLED/.test(type) && order?.cancelReason ? `Reason: ${order.cancelReason}` : (refund?.failureMessage ?? ""));

  const vars: Vars = {
    customer_first_name: order?.customerName.trim().split(/\s+/)[0] ?? "", store_name: look.storeName, order_number: order?.orderNumber ?? "", order_total: order ? formatPaise(order.totalInPaise) : "",
    courier: parcel?.courierName ?? "", tracking_number: parcel?.awbNumber || (parcel ? "none" : ""), refund_amount: refund ? formatPaise(refund.amountInPaise) : "", reason,
  };
  const rows: Rows = def.withItems && order
    ? [
        ...order.items.map((i) => ({ left: `${i.quantity} × ${i.productNameSnapshot}${i.variantLabelSnapshot ? ` (${i.variantLabelSnapshot})` : ""}`, right: formatPaise(i.priceInPaiseSnapshot * i.quantity) })).flatMap((row, n) => [row, ...(order.items[n].note ? [{ left: `"${order.items[n].note}"`, right: "" }] : [])]),
        ...(receivingText(order) ? [{ left: receivingText(order), right: "" }] : []),
        ...(order.discountInPaise > 0 ? [{ left: "Discount", right: `-${formatPaise(order.discountInPaise)}` }] : []),
        ...(order.fulfilmentType === "PICKUP" ? [] : [{ left: "Delivery", right: order.shippingInPaise > 0 ? formatPaise(order.shippingInPaise) : "Free" }]),
        ...(order.codFeeInPaise > 0 ? [{ left: "Cash on delivery fee", right: formatPaise(order.codFeeInPaise) }] : []),
        { left: order.paymentStatus === "COD_PENDING" ? (order.fulfilmentType === "PICKUP" ? "Total, to pay when you collect" : "Total, to pay on delivery") : "Total", right: formatPaise(order.totalInPaise), strong: true },
        ...((order.taxInPaise ?? 0) > 0 ? [{ left: "GST in the total", right: formatPaise(order.taxInPaise!) }] : []),
      ]
    : [];
  const url = forMerchant ? `${dashboard}/${type === "MERCHANT_RETURN_REQUESTED" || type === "MERCHANT_PROBLEM_REPORTED" ? "returns" : type === "MERCHANT_LOW_STOCK" ? "inventory" : order ? `orders/${order.id}` : type === "MERCHANT_REVIEW" ? "reviews" : "inbox"}` : product ? `${look.origin}/products/${product.slug}` : `${look.origin}/order/${order!.id}/access?t=${createOrderAccessToken(order!)}`;
  return { subject: fillVariables(texts.subject, vars).replace(/\s+/g, " "), fromName: forMerchant ? "Shopit" : look.senderName, ...(!forMerchant && look.replyTo ? { replyTo: look.replyTo } : {}), ...layout(look, { body: fillVariables(texts.body, vars), button: def.button, url, rows, forMerchant }) };
}
