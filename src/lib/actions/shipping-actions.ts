"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { ForbiddenError, requireStorePermission } from "@/lib/dal";
import { logActivity } from "@/lib/audit";
import { isOnline } from "@/lib/payments/attempts";
import { RefundError, refundOrder } from "@/lib/payments/refunds";
import { returnOrderStockTx } from "@/lib/inventory";
import {
  buildShippingAdapter,
  decryptShippingCredentials,
  encryptShippingCredentials,
  getStoreShippingAdapter,
  maskShippingCredentials,
  SUPPORTED_SHIPPING_PROVIDERS,
} from "@/lib/shipping/registry";
import type { ShippingProviderKey } from "@/lib/shipping/types";
import { getActionStore, STORE_UNAVAILABLE } from "@/lib/request-store";

export async function saveShippingIntegrationAction(
  storeId: string,
  providerRaw: string,
  _prev: { error: string | null; success: string | null },
  formData: FormData
): Promise<{ error: string | null; success: string | null }> {
  let actorId: string;
  try {
    const ctx = await requireStorePermission(storeId, "INTEGRATIONS_WRITE");
    actorId = ctx.user.id;
  } catch (err) {
    if (err instanceof ForbiddenError) return { error: err.message, success: null };
    throw err;
  }

  const provider = providerRaw.toUpperCase() as ShippingProviderKey;
  if (
    !SUPPORTED_SHIPPING_PROVIDERS.includes(provider) ||
    (provider === "MOCK" && process.env.NODE_ENV === "production")
  ) {
    return { error: "Unsupported shipping provider.", success: null };
  }

  const isEnabled = formData.get("isEnabled") === "on" || formData.get("isEnabled") === "true";
  const isTestMode = formData.get("isTestMode") !== "false";
  const existing = await prisma.merchantIntegration.findUnique({
    where: { storeId_provider: { storeId, provider } },
  });

  let creds: Record<string, unknown> = {};
  if (provider === "DELHIVERY") {
    const prev = existing?.credentialsEnc ? decryptShippingCredentials(storeId, provider, existing.credentialsEnc) : {};
    const apiToken = String(formData.get("apiToken") ?? "").trim() || String(prev.apiToken ?? "");
    const warehouseName = String(formData.get("warehouseName") ?? "").trim() || String(prev.warehouseName ?? "");
    if (!apiToken || !warehouseName) {
      return { error: "Delhivery API Token and Warehouse Name are required.", success: null };
    }
    creds = { apiToken, warehouseName, pickupPincode: String(formData.get("pickupPincode") ?? prev.pickupPincode ?? "") };
  } else if (provider === "SHIPROCKET") {
    const prev = existing?.credentialsEnc ? decryptShippingCredentials(storeId, provider, existing.credentialsEnc) : {};
    const email = String(formData.get("email") ?? "").trim() || String(prev.email ?? "");
    const password = String(formData.get("password") ?? "").trim() || String(prev.password ?? "");
    if (!email || !password) {
      return { error: "Shiprocket API email and password are required.", success: null };
    }
    creds = { email, password, pickupLocation: String(formData.get("pickupLocation") ?? prev.pickupLocation ?? "Primary") };
  }

  const credentialsEnc =
    provider === "SELF_SHIP" || provider === "MOCK" ? "" : encryptShippingCredentials(storeId, provider, creds);
  const credentialMask = maskShippingCredentials(provider, creds);

  await prisma.merchantIntegration.upsert({
    where: { storeId_provider: { storeId, provider } },
    create: {
      storeId,
      provider,
      category: "SHIPPING",
      isEnabled,
      isTestMode,
      credentialsEnc,
      credentialMask,
    },
    update: { isEnabled, isTestMode, credentialsEnc, credentialMask },
  });

  await logActivity({
    storeId,
    actorUserId: actorId,
    action: "SHIPPING_INTEGRATION_SAVED",
    entityType: "MerchantIntegration",
    metadata: { provider, isEnabled, isTestMode },
  });

  revalidatePath(`/dashboard/stores/${storeId}/integrations`);
  return { error: null, success: `${provider} shipping settings saved.` };
}

export async function testShippingIntegrationAction(
  storeId: string,
  providerRaw: string
): Promise<{ ok: boolean; message: string }> {
  try {
    await requireStorePermission(storeId, "INTEGRATIONS_WRITE");
  } catch (err) {
    if (err instanceof ForbiddenError) return { ok: false, message: err.message };
    throw err;
  }

  const provider = providerRaw.toUpperCase() as ShippingProviderKey;
  const row = await prisma.merchantIntegration.findUnique({ where: { storeId_provider: { storeId, provider } } });
  const creds = row?.credentialsEnc ? decryptShippingCredentials(storeId, provider, row.credentialsEnc) : {};
  const adapter = buildShippingAdapter(provider, creds, row?.isTestMode ?? true);
  return adapter.testConnection();
}

export async function createOrderShipmentAction(
  storeId: string,
  orderId: string,
  preferredProvider?: ShippingProviderKey
): Promise<{ ok: boolean; awbNumber?: string; error?: string }> {
  let actorId: string;
  try {
    const ctx = await requireStorePermission(storeId, "ORDERS_FULFILL");
    actorId = ctx.user.id;
  } catch (err) {
    if (err instanceof ForbiddenError) return { ok: false, error: err.message };
    throw err;
  }

  const order = await prisma.order.findFirst({
    where: { id: orderId, storeId },
    include: { items: true, shipments: true },
  });
  if (!order) return { ok: false, error: "Order not found." };
  if (order.shipments.some((s) => s.status !== "CANCELLED")) {
    return { ok: false, error: "An active shipment already exists for this order." };
  }

  const addr = (order.shippingAddress ?? {}) as { addressLine?: string; city?: string; pincode?: string };
  const adapter = await getStoreShippingAdapter(storeId, preferredProvider);
  const created = await adapter.createShipment({
    storeId,
    orderId: order.id,
    orderNumber: order.orderNumber,
    customerName: order.customerName,
    customerPhone: order.customerPhone,
    addressLine: addr.addressLine ?? "",
    city: addr.city ?? "",
    pincode: addr.pincode ?? "560001",
    paymentMethod: order.paymentMethod,
    totalInPaise: order.totalInPaise,
    weightGrams: 500,
    items: order.items.map((i) => ({
      name: i.productNameSnapshot,
      quantity: i.quantity,
      priceInPaise: i.priceInPaiseSnapshot,
    })),
  });

  await prisma.$transaction(async (tx) => {
    const shipment = await tx.shipment.create({
      data: {
        storeId,
        orderId: order.id,
        provider: adapter.providerKey,
        awbNumber: created.awbNumber,
        courierName: created.courierName,
        status: "MANIFESTED",
        labelUrl: created.labelUrl,
        codAmountInPaise: order.paymentMethod === "COD" ? order.totalInPaise : 0,
        rawResponse: created.raw as object | undefined,
      },
    });
    await tx.shipmentEvent.create({
      data: {
        shipmentId: shipment.id,
        status: "MANIFESTED",
        message: `Shipment created with ${created.courierName} (AWB: ${created.awbNumber}).`,
      },
    });
    await tx.order.update({
      where: { id: order.id },
      data: {
        status: "READY_TO_SHIP",
        courierName: created.courierName,
        trackingNumber: created.awbNumber,
      },
    });
    await tx.orderEvent.create({
      data: {
        orderId: order.id,
        storeId,
        type: "TRACKING_UPDATED",
        fromStatus: order.status,
        toStatus: "READY_TO_SHIP",
        message: `Shipped via ${created.courierName} · AWB ${created.awbNumber}`,
        actorUserId: actorId,
      },
    });
  }, { maxWait: 15_000, timeout: 30_000 });

  await logActivity({
    storeId,
    actorUserId: actorId,
    action: "SHIPMENT_CREATED",
    entityType: "Order",
    entityId: order.id,
    metadata: { awbNumber: created.awbNumber, courier: created.courierName },
  });

  revalidatePath(`/dashboard/stores/${storeId}/orders`);
  revalidatePath(`/dashboard/stores/${storeId}/orders/${order.id}`);
  revalidatePath(`/dashboard/stores/${storeId}/returns`);
  return { ok: true, awbNumber: created.awbNumber };
}

export async function bulkShipOrdersAction(
  storeId: string,
  orderIds: string[]
): Promise<{ shipped: number; failed: number }> {
  await requireStorePermission(storeId, "ORDERS_FULFILL");
  const capped = orderIds.slice(0, 50);
  let shipped = 0;
  let failed = 0;
  for (const id of capped) {
    const res = await createOrderShipmentAction(storeId, id);
    if (res.ok) shipped += 1;
    else failed += 1;
  }
  return { shipped, failed };
}

export async function markCodRemittedAction(
  storeId: string,
  shipmentId: string,
  utr: string
): Promise<{ ok: boolean; error?: string }> {
  const { user } = await requireStorePermission(storeId, "ORDERS_FULFILL");
  const cleanUtr = utr.trim();
  if (!cleanUtr) return { ok: false, error: "UTR reference is required." };

  const updated = await prisma.shipment.updateMany({
    where: { id: shipmentId, storeId, codAmountInPaise: { gt: 0 } },
    data: { codRemitted: true, codRemittedAt: new Date(), codUtr: cleanUtr },
  });
  if (updated.count === 0) return { ok: false, error: "COD shipment not found." };

  await logActivity({
    storeId,
    actorUserId: user.id,
    action: "COD_REMITTED",
    entityType: "Shipment",
    entityId: shipmentId,
    metadata: { utr: cleanUtr },
  });

  revalidatePath(`/dashboard/stores/${storeId}/returns`);
  return { ok: true };
}

function phoneTail(p: string): string {
  const d = p.replace(/\D/g, "");
  return d.length > 10 ? d.slice(-10) : d;
}

export async function requestOrderReturnAction(
  subdomainParam: string,
  orderNumber: string,
  phone: string,
  reason: string
): Promise<{ ok: boolean; error?: string; returnId?: string }> {
  const target = await getActionStore(subdomainParam);
  if (!target || target.isPreview) return { ok: false, error: STORE_UNAVAILABLE };
  const { storeId } = target;

  const cleanReason = reason.trim();
  if (!cleanReason || cleanReason.length < 3) {
    return { ok: false, error: "Please describe why you are requesting a return." };
  }

  const order = await prisma.order.findFirst({
    where: { storeId, orderNumber: { equals: orderNumber.trim(), mode: "insensitive" } },
    include: { items: true, returnRequests: true },
  });
  if (!order || phoneTail(order.customerPhone) !== phoneTail(phone)) {
    return { ok: false, error: "Order number and phone number did not match." };
  }
  if (!["DELIVERED", "FULFILLED", "SHIPPED"].includes(order.status)) {
    return { ok: false, error: "Returns can only be requested for shipped or delivered orders." };
  }
  if (order.returnRequests.some((r) => r.status !== "REJECTED")) {
    return { ok: false, error: "A return request already exists for this order." };
  }

  const created = await prisma.$transaction(async (tx) => {
    const req = await tx.returnRequest.create({
      data: {
        storeId,
        orderId: order.id,
        customerPhone: order.customerPhone,
        reason: cleanReason,
        status: "REQUESTED",
        refundAmountInPaise: order.totalInPaise,
        items: {
          create: order.items.map((item) => ({ orderItemId: item.id, quantity: item.quantity })),
        },
      },
    });
    await tx.order.update({ where: { id: order.id }, data: { status: "RETURN_REQUESTED" } });
    await tx.orderEvent.create({
      data: {
        orderId: order.id,
        storeId,
        type: "STATUS_CHANGED",
        fromStatus: order.status,
        toStatus: "RETURN_REQUESTED",
        message: `Customer requested return: ${cleanReason}`,
      },
    });
    return req;
  });

  return { ok: true, returnId: created.id };
}

export async function updateReturnRequestAction(
  storeId: string,
  returnId: string,
  nextStatus: "APPROVED" | "PICKUP_SCHEDULED" | "RECEIVED" | "REFUNDED" | "REJECTED"
): Promise<{ ok: boolean; error?: string }> {
  let actorId: string;
  try {
    const ctx = await requireStorePermission(storeId, "ORDERS_CANCEL_REFUND");
    actorId = ctx.user.id;
  } catch (err) {
    if (err instanceof ForbiddenError) return { ok: false, error: err.message };
    throw err;
  }

  const ret = await prisma.returnRequest.findFirst({
    where: { id: returnId, storeId },
    include: { order: true },
  });
  if (!ret) return { ok: false, error: "Return request not found." };

  let reverseAwb = ret.reverseAwb;
  if (nextStatus === "PICKUP_SCHEDULED" && !reverseAwb) {
    const addr = (ret.order.shippingAddress ?? {}) as { addressLine?: string; city?: string; pincode?: string };
    const adapter = await getStoreShippingAdapter(storeId);
    const pickup = await adapter.createReturn({
      orderNumber: ret.order.orderNumber,
      customerName: ret.order.customerName,
      customerPhone: ret.order.customerPhone,
      addressLine: addr.addressLine ?? "",
      city: addr.city ?? "",
      pincode: addr.pincode ?? "560001",
    });
    reverseAwb = pickup.reverseAwb;
  }

  if (nextStatus === "REFUNDED") {
    // A return counts as refunded only when the money really went back (PO-STAT-09).
    const wanted = ret.refundAmountInPaise || ret.order.totalInPaise;
    const done = await prisma.refund.aggregate({ _sum: { amountInPaise: true }, where: { storeId, orderId: ret.orderId, status: "PROCESSED" } });
    if ((done._sum.amountInPaise ?? 0) < wanted) {
      if (!isOnline(ret.order.paymentMethod)) return { ok: false, error: "Send the money back first and record the bank or UPI reference under Refund on the order page." };
      // After a refused refund the next click is a new refund; while one is open it stays the same one.
      const refused = await prisma.refund.count({ where: { storeId, orderId: ret.orderId, status: "FAILED" } });
      try {
        const refund = await refundOrder({ storeId, orderId: ret.orderId, amountInPaise: wanted, reason: `Return refund (${ret.reason})`, method: "GATEWAY", key: `return_${ret.id}_${refused}`, actorUserId: actorId });
        if (refund.status !== "PROCESSED") return { ok: false, error: refund.message };
      } catch (err) {
        if (err instanceof RefundError) return { ok: false, error: err.message };
        throw err;
      }
    }
  }

  await prisma.$transaction(async (tx) => {
    await tx.returnRequest.update({
      where: { id: ret.id },
      data: { status: nextStatus, reverseAwb },
    });

    if (nextStatus === "RECEIVED" || nextStatus === "REFUNDED") {
      const { restockedUnits } = await returnOrderStockTx(tx, {
        orderId: ret.orderId,
        reason: "RETURN_RESTOCKED",
        actorUserId: actorId,
      });
      if (restockedUnits > 0) {
        await tx.orderEvent.create({
          data: {
            orderId: ret.orderId,
            storeId,
            type: "INVENTORY_RESTOCKED",
            message: "Inventory restocked on return receipt.",
            actorUserId: actorId,
          },
        });
      }
      await tx.order.update({
        where: { id: ret.orderId },
        data: { status: "RETURNED" },
      });
    }
  });

  revalidatePath(`/dashboard/stores/${storeId}/returns`);
  revalidatePath(`/dashboard/stores/${storeId}/orders`);
  revalidatePath(`/dashboard/stores/${storeId}/orders/${ret.orderId}`);
  return { ok: true };
}
