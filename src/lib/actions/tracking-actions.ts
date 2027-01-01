"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { logActivity } from "@/lib/audit";
import { ForbiddenError, requireStorePermission } from "@/lib/dal";
import { prisma } from "@/lib/db";
import { callbackUrl, checkGoogleClient, GOOGLE_SIGNIN, isGoogleConfigured, openGoogleKeys, platformGoogleClient, sealGoogleKeys } from "@/lib/customers/google";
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

const addressHelp = () => `Google does not know our address yet. In your Google client, under "Authorized redirect URIs", add ${callbackUrl()} and press Save. Google may need a few minutes.`;
const googleRow = (storeId: string) => ({ storeId_provider: { storeId, provider: GOOGLE_SIGNIN } });

/** Shows or hides "Continue with Google". Hiding always works and keeps the keys. */
export async function saveGoogleSignInAction(storeId: string, isEnabled: boolean): Promise<TrackingState> {
  try {
    const { user } = await requireStorePermission(storeId, "INTEGRATIONS_WRITE");
    const on = isEnabled === true;
    const row = await prisma.merchantIntegration.findUnique({ where: googleRow(storeId), select: { credentialsEnc: true } });
    if (on && !row?.credentialsEnc && !isGoogleConfigured()) return { error: "Enter your Google Client ID and Client secret first." };
    if (on) {
      const problem = await checkGoogleClient(row?.credentialsEnc ? openGoogleKeys(storeId, row.credentialsEnc) : platformGoogleClient()!);
      if (problem === "KEYS") return { error: row?.credentialsEnc ? "Google refuses these keys. Enter the Client ID and Client secret again." : "The Google client of Shopit does not work now. You can use your own keys." };
      if (problem === "ADDRESS") return { error: row?.credentialsEnc ? addressHelp() : "The Google client of Shopit is not finished yet. You can use your own keys." };
    }
    const data = { category: "AUTH", isTestMode: false, isEnabled: on, ...(on ? { lastTestStatus: null, lastTestError: null } : {}) };
    await prisma.merchantIntegration.upsert({ where: googleRow(storeId), create: { storeId, provider: GOOGLE_SIGNIN, ...data }, update: data });
    await logActivity({ storeId, actorUserId: user.id, action: "GOOGLE_SIGNIN_SAVED", entityType: "MerchantIntegration", metadata: { isEnabled: on } });
    revalidatePath(`/dashboard/stores/${storeId}/integrations`);
    return { error: null, success: on ? "Customers can now sign in with Google." : "Switched off. These customers can sign in with a code by email." };
  } catch (err) {
    if (err instanceof ForbiddenError) return { error: err.message };
    throw err;
  }
}

const googleKeys = z.object({
  clientId: z.string().trim().max(200).regex(/^[\w-]+\.apps\.googleusercontent\.com$/, 'The Client ID ends with ".apps.googleusercontent.com".'),
  clientSecret: z.string().trim().min(10, "Enter the Client secret.").max(200).regex(/^\S+$/, "The Client secret has no spaces."),
});
/** The store uses its own Google client. Keys that Google refuses are not saved; the secret is never shown again. */
export async function saveGoogleKeysAction(storeId: string, input: z.input<typeof googleKeys>): Promise<TrackingState> {
  try {
    const { user } = await requireStorePermission(storeId, "INTEGRATIONS_WRITE");
    const parsed = googleKeys.safeParse(input);
    if (!parsed.success) return { error: parsed.error.issues[0].message };
    const client = { id: parsed.data.clientId, secret: parsed.data.clientSecret };
    const problem = await checkGoogleClient(client);
    if (problem === "KEYS") return { error: "Google refuses these keys, so they were not saved. Check that both belong to the same client." };
    const isEnabled = problem !== "ADDRESS";
    const data = { category: "AUTH", isTestMode: false, isEnabled, credentialsEnc: sealGoogleKeys(storeId, client), credentialMask: maskSecret(client.id.split(".")[0]), lastTestedAt: new Date(), lastTestStatus: problem === null ? "OK" : null, lastTestError: null };
    await prisma.merchantIntegration.upsert({ where: googleRow(storeId), create: { storeId, provider: GOOGLE_SIGNIN, ...data }, update: data });
    await logActivity({ storeId, actorUserId: user.id, action: "GOOGLE_KEYS_SAVED", entityType: "MerchantIntegration", metadata: { isEnabled } });
    revalidatePath(`/dashboard/stores/${storeId}/integrations`);
    if (problem === "ADDRESS") return { error: `Your keys are saved, but the button stays hidden. ${addressHelp()} Then press Switch on.` };
    return { error: null, success: problem === "UNREACHABLE" ? "Saved. Google did not answer, so please try it once in your shop." : "Connected. Customers can now sign in with Google." };
  } catch (err) {
    if (err instanceof ForbiddenError) return { error: err.message };
    throw err;
  }
}

/** Back to the shared client of Shopit, or off when there is none. */
export async function removeGoogleKeysAction(storeId: string): Promise<TrackingState> {
  try {
    const { user } = await requireStorePermission(storeId, "INTEGRATIONS_WRITE");
    await prisma.merchantIntegration.updateMany({ where: { storeId, provider: GOOGLE_SIGNIN }, data: { credentialsEnc: "", credentialMask: "", isEnabled: false, lastTestStatus: null, lastTestError: null } });
    await logActivity({ storeId, actorUserId: user.id, action: "GOOGLE_KEYS_REMOVED", entityType: "MerchantIntegration" });
    revalidatePath(`/dashboard/stores/${storeId}/integrations`);
    return { error: null, success: "Your keys are removed and Google sign-in is off." };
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
