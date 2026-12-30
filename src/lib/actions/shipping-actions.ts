"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { ForbiddenError, requireStorePermission } from "@/lib/dal";
import { logActivity } from "@/lib/audit";
import { moveReturn, refundReturn, resolveExchange } from "@/lib/orders/returns";
import { OrderError, type Actor } from "@/lib/orders/service";
import { createShipment, moveShipment } from "@/lib/orders/shipments";
import { RefundError } from "@/lib/payments/refunds";
import type { StorePermission } from "@/lib/rbac";
import { validateTrackingUrl } from "@/lib/shipping/guards";
import {
  buildShippingAdapter,
  decryptShippingCredentials,
  encryptShippingCredentials,
  maskShippingCredentials,
  SUPPORTED_SHIPPING_PROVIDERS,
} from "@/lib/shipping/registry";
import type { ShippingProviderKey } from "@/lib/shipping/types";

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

type ShipResult = { ok: boolean; awbNumber?: string; error?: string };

const parcelSchema = z.object({
  provider: z.enum(["DELHIVERY", "SHIPROCKET", "SELF_SHIP", "MOCK"]).optional(),
  items: z.array(z.object({ orderItemId: z.string().min(1).max(60), quantity: z.number().int().min(0).max(999) })).max(100).optional(),
  own: z.object({
    courierName: z.string().trim().min(2, "Enter who delivers the parcel.").max(80),
    trackingNumber: z.string().trim().max(60).regex(/^[\w./-]*$/, "The tracking number can hold letters, numbers and - . / only."),
    trackingUrl: z.string().trim().max(500).refine((v) => v === "" || validateTrackingUrl(v) !== null, "The tracking link has to start with https://.").transform((v) => validateTrackingUrl(v)),
  }).optional(),
});

/** Runs an order step for staff and turns refusals into messages. */
async function asStaff<T extends object>(storeId: string, permission: StorePermission, orderPages: boolean, work: (actor: Actor & { userId: string }) => Promise<T>): Promise<T & { ok: boolean; error?: string }> {
  try {
    const { user } = await requireStorePermission(storeId, permission);
    const result = await work({ type: "STAFF", userId: user.id });
    if (orderPages) for (const page of ["orders", "returns", "inventory"]) revalidatePath(`/dashboard/stores/${storeId}/${page}`, "layout");
    return { ok: true, ...result };
  } catch (err) {
    if (err instanceof ForbiddenError || err instanceof OrderError || err instanceof RefundError) return { ok: false, error: err.message } as T & { ok: boolean; error?: string };
    if (err instanceof z.ZodError) return { ok: false, error: err.issues[0].message } as T & { ok: boolean; error?: string };
    throw err;
  }
}

export async function createOrderShipmentAction(storeId: string, orderId: string, input: z.input<typeof parcelSchema> = {}): Promise<ShipResult> {
  return asStaff(storeId, "ORDERS_FULFILL", true, async (actor) => {
    const { awbNumber } = await createShipment({ storeId, orderId, actor, ...parcelSchema.parse(input) });
    await logActivity({ storeId, actorUserId: actor.userId, action: "SHIPMENT_CREATED", entityType: "Order", entityId: orderId, metadata: { awbNumber } });
    return { awbNumber };
  });
}

/** Steps staff report for a parcel. */
export async function updateShipmentStatusAction(storeId: string, shipmentId: string, to: string): Promise<{ ok: boolean; error?: string }> {
  return asStaff(storeId, "ORDERS_FULFILL", true, async (actor) => {
    await moveShipment({ storeId, shipmentId, to: z.enum(["PICKED_UP", "OUT_FOR_DELIVERY", "DELIVERED", "UNDELIVERED", "RTO_INITIATED", "RTO_DELIVERED", "CANCELLED", "LOST"]).parse(to), actor });
    return {};
  });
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

const returnMoveSchema = z.object({
  to: z.enum(["APPROVED", "PICKUP_SCHEDULED", "RECEIVED", "REJECTED"]),
  note: z.string().trim().max(500).optional(),
  sellable: z.array(z.object({ orderItemId: z.string().min(1).max(60), quantity: z.number().int().min(0).max(999) })).max(100).optional(),
});

/** AC-RET-01, 02. "Refunded" is not here: it follows from the refund (PO-STAT-09). */
export async function updateReturnRequestAction(storeId: string, returnId: string, input: z.input<typeof returnMoveSchema>): Promise<{ ok: boolean; error?: string }> {
  return asStaff(storeId, "ORDERS_CANCEL_REFUND", true, async (actor) => {
    await moveReturn({ storeId, returnId, actor, ...returnMoveSchema.parse(input) });
    return {};
  });
}

export async function refundReturnAction(storeId: string, returnId: string, input: { amountInPaise: number; manualReference?: string }): Promise<{ ok: boolean; error?: string; message?: string }> {
  return asStaff(storeId, "ORDERS_CANCEL_REFUND", true, async (actor) => {
    const data = z.object({ amountInPaise: z.number().int().positive("Enter the amount."), manualReference: z.string().trim().min(3, "Enter the bank or UPI reference.").max(100).optional() }).parse(input);
    const refund = await refundReturn({ storeId, returnId, ...data, actorUserId: actor.userId });
    if (refund.status === "FAILED") throw new OrderError(refund.message);
    return { message: refund.message };
  });
}

export async function resolveExchangeAction(storeId: string, returnId: string): Promise<{ ok: boolean; error?: string }> {
  return asStaff(storeId, "ORDERS_CANCEL_REFUND", true, async (actor) => {
    await resolveExchange(storeId, returnId, actor);
    return {};
  });
}
