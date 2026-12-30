"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { logActivity } from "@/lib/audit";
import { ForbiddenError, requireStorePermission } from "@/lib/dal";
import { prisma } from "@/lib/db";
import { GOOGLE_SIGNIN, isGoogleConfigured } from "@/lib/customers/google";
import { FEED_PROVIDER, feedSettingsSchema, type FeedSettings } from "@/lib/feed/google";
import { canAccessOrder } from "@/lib/order-access";
import { getActionStore } from "@/lib/request-store";
import type { TrackEvent } from "@/lib/tracking/events";
import { ga4FromServer, loadTags } from "@/lib/tracking/load";
import { encryptTrackingSecret, isServerProvider } from "@/lib/tracking/server";
import { maskSecret } from "@/lib/crypto";
import { readTrackerId, TRACKERS, type TrackerKey } from "@/lib/tracking/providers";
import { takePurchaseEvent } from "@/lib/tracking/purchase";

export type TrackingState = { error: string | null; success?: string };

const inputSchema = z.object({ provider: z.enum(Object.keys(TRACKERS) as [TrackerKey, ...TrackerKey[]]), id: z.string().max(500), isEnabled: z.boolean(), secret: z.string().trim().max(500).regex(/^\S*$/, "spaces").optional(), removeSecret: z.boolean().optional() });

/** An empty id disconnects the service. */
export async function saveAnalyticsIntegrationAction(storeId: string, input: z.input<typeof inputSchema>): Promise<TrackingState> {
  try {
    const { user } = await requireStorePermission(storeId, "INTEGRATIONS_WRITE");
    const parsed = inputSchema.safeParse(input);
    if (!parsed.success) return { error: parsed.error.issues[0].path[0] === "secret" ? "The key has no spaces and at most 500 letters." : "Unknown service." };
    const { provider, isEnabled, secret, removeSecret } = parsed.data;
    const { name, field, example } = TRACKERS[provider];
    const key = { storeId_provider: { storeId, provider } };
    if (parsed.data.id.trim() === "") {
      await prisma.merchantIntegration.deleteMany({ where: { storeId, provider } });
      await logActivity({ storeId, actorUserId: user.id, action: "INTEGRATION_DISCONNECTED", entityType: "MerchantIntegration", metadata: { provider } });
      revalidatePath(`/dashboard/stores/${storeId}/integrations`);
      return { error: null, success: `${name} is not connected.` };
    }
    const id = readTrackerId(provider, parsed.data.id);
    if (!id) return { error: `This is not a ${field}. It looks like ${example}.` };
    // An empty field keeps the key that was saved; it is never shown again (IN-04).
    const keys = !isServerProvider(provider) ? {} : removeSecret ? { credentialsEnc: "", credentialMask: "", lastTestStatus: null, lastTestError: null } : secret ? { credentialsEnc: encryptTrackingSecret(storeId, provider, secret), credentialMask: maskSecret(secret), lastTestStatus: null, lastTestError: null } : {};
    const data = { category: "ANALYTICS", isEnabled, isTestMode: false, publicConfig: { id }, ...keys };
    await prisma.merchantIntegration.upsert({ where: key, create: { storeId, provider, ...data }, update: data });
    await logActivity({ storeId, actorUserId: user.id, action: "INTEGRATION_SAVED", entityType: "MerchantIntegration", metadata: { provider, isEnabled } });
    revalidatePath(`/dashboard/stores/${storeId}/integrations`);
    revalidatePath("/storefront", "layout");
    return { error: null, success: isEnabled ? "Saved. Open your shop and check there that the visit arrives; we cannot see it from here." : "Saved, but switched off." };
  } catch (err) {
    if (err instanceof ForbiddenError) return { error: err.message };
    throw err;
  }
}

export async function updatePrivacySettingsAction(storeId: string, askFirst: boolean): Promise<TrackingState> {
  try {
    const { user } = await requireStorePermission(storeId, "SETTINGS_WRITE");
    const privacy = { cookieConsent: askFirst === false ? "OFF" : "REQUIRED" };
    await prisma.$transaction(async (tx) => {
      const [row] = await tx.$queryRaw<{ settings: unknown }[]>`SELECT settings FROM "Store" WHERE id = ${storeId} FOR UPDATE`;
      await tx.store.update({ where: { id: storeId }, data: { settings: { ...(row.settings as object), privacy } } });
    });
    await logActivity({ storeId, actorUserId: user.id, action: "PRIVACY_SETTINGS_UPDATED", entityType: "Store", entityId: storeId, metadata: privacy });
    revalidatePath(`/dashboard/stores/${storeId}/integrations`);
    revalidatePath("/storefront", "layout");
    return { error: null, success: "Saved." };
  } catch (err) {
    if (err instanceof ForbiddenError) return { error: err.message };
    throw err;
  }
}

const feedInput = z.object({ isEnabled: z.boolean() });
export async function saveProductFeedAction(storeId: string, input: { isEnabled: boolean } & FeedSettings): Promise<TrackingState> {
  try {
    const { user } = await requireStorePermission(storeId, "INTEGRATIONS_WRITE");
    const parsed = feedInput.safeParse(input);
    if (!parsed.success) return { error: "Please try again." };
    const data = { category: "ANALYTICS", isTestMode: false, isEnabled: parsed.data.isEnabled, settings: feedSettingsSchema.parse(input) };
    await prisma.merchantIntegration.upsert({ where: { storeId_provider: { storeId, provider: FEED_PROVIDER } }, create: { storeId, provider: FEED_PROVIDER, ...data }, update: data });
    await logActivity({ storeId, actorUserId: user.id, action: "PRODUCT_FEED_SAVED", entityType: "MerchantIntegration", metadata: { isEnabled: data.isEnabled } });
    revalidatePath(`/dashboard/stores/${storeId}/integrations`);
    return { error: null, success: "Saved." };
  } catch (err) {
    if (err instanceof ForbiddenError) return { error: err.message };
    throw err;
  }
}

/** Whether shoppers may use "Continue with Google". Nothing to set up at Google for the merchant. */
export async function saveGoogleSignInAction(storeId: string, isEnabled: boolean): Promise<TrackingState> {
  try {
    const { user } = await requireStorePermission(storeId, "INTEGRATIONS_WRITE");
    if (isEnabled === true && !isGoogleConfigured()) return { error: "Google sign-in is not available on Shopit yet." };
    const data = { category: "AUTH", isTestMode: false, isEnabled: isEnabled === true };
    await prisma.merchantIntegration.upsert({ where: { storeId_provider: { storeId, provider: GOOGLE_SIGNIN } }, create: { storeId, provider: GOOGLE_SIGNIN, ...data }, update: data });
    await logActivity({ storeId, actorUserId: user.id, action: "GOOGLE_SIGNIN_SAVED", entityType: "MerchantIntegration", metadata: { isEnabled: data.isEnabled } });
    revalidatePath(`/dashboard/stores/${storeId}/integrations`);
    return { error: null, success: data.isEnabled ? "Customers can now sign in with Google." : "Switched off. These customers can sign in with a code by email." };
  } catch (err) {
    if (err instanceof ForbiddenError) return { error: err.message };
    throw err;
  }
}

/** For the order page: the purchase, once, and only to a browser that may see the order. */
export async function takePurchaseEventAction(param: string, orderId: string): Promise<TrackEvent | null> {
  const target = await getActionStore(param);
  if (!target || target.isPreview || typeof orderId !== "string" || !(await loadTags(target.store))) return null;
  const order = await prisma.order.findFirst({ where: { id: orderId, storeId: target.storeId } });
  if (!order || !(await canAccessOrder(order))) return null;
  const event = await takePurchaseEvent(target.storeId, orderId, await ga4FromServer(target.storeId));
  return event;
}
