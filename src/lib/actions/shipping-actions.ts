"use server";

import { answerProblem, problemAnswer } from "@/lib/orders/problems";
import { ownParcel } from "@/lib/shipping/own-parcel";
import { randomBytes } from "node:crypto";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import { allowAttempt, TOO_MANY } from "@/lib/client-limit";
import { encryptSecret } from "@/lib/crypto";
import { prisma } from "@/lib/db";
import { ForbiddenError, requireStorePermission } from "@/lib/dal";
import { logActivity } from "@/lib/audit";
import { moveReturn, refundReturn, resolveExchange } from "@/lib/orders/returns";
import { OrderError, type Actor } from "@/lib/orders/service";
import { parcelSize } from "@/lib/shipping/parcel";
import { createReturnPickup, createShipment, editOwnTracking, moveShipment } from "@/lib/orders/shipments";
import { RefundError } from "@/lib/payments/refunds";
import type { StorePermission } from "@/lib/rbac";
import { getWebhookOrigin } from "@/lib/request-origin";
import { ShiprocketShippingProvider } from "@/lib/shipping/shiprocket";
import { syncShipment, TRACKED_PROVIDERS } from "@/lib/shipping/tracking";
import {
  buildShippingAdapter,
  courierSecretContext,
  decryptShippingCredentials,
  encryptShippingCredentials,
  maskShippingCredentials,
} from "@/lib/shipping/registry";
import type { ShippingProviderKey } from "@/lib/shipping/types";

export type CourierFormState = { error: string | null; success: string | null; /** Shown once. */ webhook?: { url: string; key: string } };

/** Delhivery comes later (blueprint Phase 18), so it cannot be switched on. */
const OFFERED: ShippingProviderKey[] = ["SHIPROCKET", "SELF_SHIP", "MOCK"];

export async function saveShippingIntegrationAction(storeId: string, providerRaw: string, _prev: CourierFormState, formData: FormData): Promise<CourierFormState> {
  void _prev;
  const bad = (error: string): CourierFormState => ({ error, success: null });
  let actorUserId: string;
  try {
    actorUserId = (await requireStorePermission(storeId, "INTEGRATIONS_WRITE")).user.id;
  } catch (err) {
    if (err instanceof ForbiddenError) return bad(err.message);
    throw err;
  }
  const provider = providerRaw.toUpperCase() as ShippingProviderKey;
  if (!OFFERED.includes(provider) || (provider === "MOCK" && process.env.NODE_ENV === "production")) return bad("Unsupported shipping provider.");
  const isEnabled = ["on", "true"].includes(String(formData.get("isEnabled")));
  const key = { storeId_provider: { storeId, provider } };
  const known = await prisma.merchantIntegration.findUnique({ where: key });
  let more: Prisma.MerchantIntegrationUncheckedUpdateInput = { credentialMask: maskShippingCredentials(provider, {}) };
  let state: CourierFormState = { error: null, success: "Saved." };

  if (provider === "SHIPROCKET") {
    const old = known?.credentialsEnc ? decryptShippingCredentials(storeId, provider, known.credentialsEnc) : {};
    const field = (name: string, max: number) => String(formData.get(name) ?? "").trim().slice(0, max) || String(old[name] ?? "");
    const creds = { email: field("email", 254), password: field("password", 200), pickupLocation: field("pickupLocation", 100) };
    if (!creds.email || !creds.password) return bad("Enter the email and password of your Shiprocket API user.");
    // Keys that do not work are not saved (SH-02).
    const adapter = new ShiprocketShippingProvider(creds);
    const test = await adapter.testConnection();
    if (!test.ok) return bad(test.message);
    const pickups = await adapter.pickupNames().catch((): string[] => []);
    if (creds.pickupLocation && pickups.length > 0 && !pickups.includes(creds.pickupLocation)) return bad("Shiprocket does not know this pickup address any more. Choose another one.");
    const newKey = !known?.webhookSecretEnc || formData.get("renewWebhook") === "on" ? randomBytes(24).toString("hex") : null;
    const webhookToken = known?.webhookToken ?? randomBytes(16).toString("hex");
    more = {
      credentialsEnc: encryptShippingCredentials(storeId, provider, creds), credentialMask: creds.email.replace(/^(.).*(@.*)$/, "$1***$2"), publicConfig: { pickups, pickupLocation: creds.pickupLocation }, webhookToken,
      ...(newKey ? { webhookSecretEnc: encryptSecret(newKey, courierSecretContext(storeId, provider)) } : {}), isTestMode: false, lastTestedAt: new Date(), lastTestStatus: "OK", lastTestError: null, consecutiveFailures: 0,
    };
    state = { error: null, success: test.message, ...(newKey ? { webhook: { url: `${getWebhookOrigin()}/api/webhooks/courier/${webhookToken}`, key: newKey } } : {}) };
  }
  await prisma.merchantIntegration.upsert({ where: key, create: { ...(more as Prisma.MerchantIntegrationUncheckedCreateInput), storeId, provider, category: "SHIPPING", isEnabled }, update: { ...more, isEnabled } });
  await logActivity({ storeId, actorUserId, action: "SHIPPING_INTEGRATION_SAVED", entityType: "MerchantIntegration", metadata: { provider, isEnabled } });
  revalidatePath(`/dashboard/stores/${storeId}/integrations`);
  return state;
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
  provider: z.enum(["SHIPROCKET", "SELF_SHIP", "MOCK"]).optional(),
  parcel: parcelSize.optional(),
  items: z.array(z.object({ orderItemId: z.string().min(1).max(60), quantity: z.number().int().min(0).max(999) })).max(100).optional(),
  own: ownParcel.optional(),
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

/** Carrier, number and link of a parcel the store sends itself. */
export async function editParcelTrackingAction(storeId: string, shipmentId: string, input: z.input<typeof ownParcel>): Promise<{ ok: boolean; error?: string }> {
  return asStaff(storeId, "ORDERS_FULFILL", true, async (actor) => {
    await editOwnTracking({ storeId, shipmentId, own: ownParcel.parse(input), actor });
    return {};
  });
}

/** Steps staff report for a parcel. */
export async function updateShipmentStatusAction(storeId: string, shipmentId: string, to: string): Promise<{ ok: boolean; error?: string }> {
  return asStaff(storeId, "ORDERS_FULFILL", true, async (actor) => {
    const parcel = await prisma.shipment.findFirst({ where: { id: shipmentId, storeId }, select: { provider: true } });
    // The courier reports its own steps; a guess of ours would be wrong news to the shopper.
    if (to !== "CANCELLED" && parcel && TRACKED_PROVIDERS.includes(parcel.provider)) throw new OrderError("This courier reports the steps itself. Use \"Ask for news\".");
    await moveShipment({ storeId, shipmentId, to: z.enum(["PICKED_UP", "OUT_FOR_DELIVERY", "DELIVERED", "UNDELIVERED", "RTO_INITIATED", "RTO_DELIVERED", "CANCELLED", "LOST"]).parse(to), actor });
    return {};
  });
}

export async function refreshShipmentTrackingAction(storeId: string, shipmentId: string): Promise<{ ok: boolean; error?: string; message?: string }> {
  return asStaff(storeId, "ORDERS_READ", true, async () => {
    const parcel = await prisma.shipment.findFirst({ where: { id: shipmentId, storeId }, select: { id: true } });
    if (!parcel) throw new OrderError("Parcel not found.");
    if (!(await allowAttempt("tracking", null, { key: shipmentId, limit: 6, windowSeconds: 600 }))) throw new OrderError(TOO_MANY);
    if (!(await syncShipment(shipmentId))) throw new OrderError("The courier did not answer. We ask again by ourselves.");
    return { message: "The news of the courier is up to date." };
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

/** Accept, decline or close a report of a damaged or wrong item. */
export async function answerProblemReportAction(storeId: string, reportId: string, input: z.input<typeof problemAnswer>): Promise<{ ok: boolean; error?: string }> {
  return asStaff(storeId, "ORDERS_CANCEL_REFUND", true, async (actor) => {
    const answer = problemAnswer.parse(input);
    await answerProblem({ storeId, reportId, answer, actor });
    await logActivity({ storeId, actorUserId: actor.userId, action: "PROBLEM_REPORT_ANSWERED", entityType: "ProblemReport", entityId: reportId, metadata: { to: answer.to } });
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

/** Books a pickup at the customer; the courier takes its price from the merchant's wallet. */
export async function collectReturnAction(storeId: string, returnId: string): Promise<{ ok: boolean; error?: string; message?: string }> {
  return asStaff(storeId, "ORDERS_CANCEL_REFUND", true, async (actor) => {
    const { awbNumber } = await createReturnPickup(storeId, returnId, actor);
    await logActivity({ storeId, actorUserId: actor.userId, action: "RETURN_PICKUP_BOOKED", entityType: "ReturnRequest", entityId: returnId, metadata: { awbNumber } });
    return { message: `Pickup booked, number ${awbNumber}.` };
  });
}

export async function resolveExchangeAction(storeId: string, returnId: string): Promise<{ ok: boolean; error?: string }> {
  return asStaff(storeId, "ORDERS_CANCEL_REFUND", true, async (actor) => {
    await resolveExchange(storeId, returnId, actor);
    return {};
  });
}
