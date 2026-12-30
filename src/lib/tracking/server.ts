import { createHash } from "node:crypto";
import { Prisma } from "@/generated/prisma/client";
import { decryptSecret, encryptSecret } from "@/lib/crypto";
import { prisma } from "@/lib/db";
import { readPrivacySettings } from "@/lib/store-settings";
import { getCanonicalOrigin } from "@/lib/storefront-seo";
import { toGoogle, toMeta } from "./events";
import { readTrackerId } from "./providers";
import { CONFIRMED, purchaseEvent, type Attribution } from "./purchase";

/**
 * Purchases sent from the server (§15.3), for shoppers who never come back from the bank's page. A job
 * looks for orders that still have to be reported, so nothing is lost when a service or the worker is down.
 */
export const SERVER_PROVIDERS = ["GA4", "META_PIXEL"] as const;
export type ServerProvider = (typeof SERVER_PROVIDERS)[number];
export const isServerProvider = (p: string): p is ServerProvider => (SERVER_PROVIDERS as readonly string[]).includes(p);
const META_VERSION = "v27.0"; // latest on 30 December 2026; Meta keeps a version about two years
const HOUR = 3_600_000;
/** Google takes events of the last 72 hours, Meta of 7 days; an hour less, so that none is on the edge. */
const WINDOW = { GA4: 71 * HOUR, META_PIXEL: 167 * HOUR };
const AGAIN_AFTER = 10 * 60_000;
const BATCH = 100;

const label = (storeId: string, provider: string) => `${storeId}:${provider}`;
export const encryptTrackingSecret = (storeId: string, provider: ServerProvider, secret: string) => encryptSecret(secret, label(storeId, provider));
const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");

type Result = "SENT" | "AGAIN" | "REFUSED";
const post = async (url: string, body: object): Promise<Response | null> => {
  try {
    return await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(10_000), redirect: "error" });
  } catch {
    return null; // never log it: the address holds the secret
  }
};

type DueOrder = Prisma.OrderGetPayload<object>;
async function toGa4(order: DueOrder, seen: Attribution, id: string, secret: string): Promise<Result> {
  const { name, params } = toGoogle(await purchaseEvent(order.id));
  // Without a cookie of Google the sale is counted, but belongs to no visit.
  const clientId = seen.gaClient ?? `${parseInt(sha256(order.id).slice(0, 8), 16)}.${Math.floor(order.placedAt.getTime() / 1000)}`;
  const address = `https://www.google-analytics.com/mp/collect?${new URLSearchParams({ measurement_id: id, api_secret: secret })}`;
  const res = await post(address, {
    client_id: clientId, timestamp_micros: order.placedAt.getTime() * 1000,
    events: [{ name, params: { ...params, engagement_time_msec: 1, ...(seen.gaSession ? { session_id: seen.gaSession } : {}) } }],
  });
  return res?.ok ? "SENT" : "AGAIN";
}

async function toMetaServer(order: DueOrder, seen: Attribution, id: string, secret: string, origin: string): Promise<Result> {
  const event = await purchaseEvent(order.id);
  const { name, params, eventId } = toMeta(event)!;
  const res = await post(`https://graph.facebook.com/${META_VERSION}/${id}/events`, {
    access_token: secret,
    data: [{
      event_name: name, event_time: Math.floor(order.placedAt.getTime() / 1000), event_id: eventId, action_source: "website", event_source_url: `${origin}/checkout`, custom_data: params,
      user_data: {
        em: [sha256(order.customerEmail.trim().toLowerCase())], ph: [sha256(order.customerPhone.replace(/\D/g, "").replace(/^0+/, ""))],
        client_user_agent: seen.agent ?? "unknown", ...(seen.address ? { client_ip_address: seen.address } : {}), ...(seen.fbp ? { fbp: seen.fbp } : {}), ...(seen.fbc ? { fbc: seen.fbc } : {}),
      },
    }],
  });
  if (res?.ok) return "SENT";
  if (!res || res.status >= 500 || res.status === 429) return "AGAIN";
  const code = ((await res.json().catch(() => null)) as { error?: { code?: number } } | null)?.error?.code;
  return [4, 17, 80004].includes(code ?? 0) ? "AGAIN" : "REFUSED"; // the first three mean: too many calls
}

/** Runs every minute. Each order is taken by one run at a time; what fails is tried again until it is too late. */
export async function sendDuePurchases(now = new Date()): Promise<{ sent: number; failed: number }> {
  const count = { sent: 0, failed: 0 };
  const rows = await prisma.merchantIntegration.findMany({
    where: { provider: { in: [...SERVER_PROVIDERS] }, category: "ANALYTICS", isEnabled: true, credentialsEnc: { not: "" }, OR: [{ lastTestStatus: null }, { lastTestStatus: { not: "ERROR" } }], store: { status: "ACTIVE" } },
    include: { store: { select: { id: true, subdomain: true, settings: true, integrations: { where: { provider: "GTM", isEnabled: true }, select: { id: true } } } } },
  });
  for (const row of rows) {
    const provider = row.provider as ServerProvider;
    const id = readTrackerId(provider, (row.publicConfig as { id?: unknown }).id);
    // With Tag Manager the merchant's own tag reports the sale to Analytics.
    if (!id || (provider === "GA4" && row.store.integrations.length > 0)) continue;
    const consent = readPrivacySettings(row.store.settings).cookieConsent === "REQUIRED" ? Prisma.sql`attribution->>'consent' = 'yes'` : Prisma.sql`attribution->>'consent' IS DISTINCT FROM 'no'`;
    const [done, taken] = [`sent:${provider}`, `try:${provider}`];
    const due = await prisma.$queryRaw<{ id: string }[]>`
      UPDATE "Order" SET attribution = attribution || jsonb_build_object(${taken}::text, ${now.toISOString()}::text) WHERE id IN (
        SELECT id FROM "Order" WHERE "storeId" = ${row.storeId} AND source = 'STOREFRONT' AND status::text IN ${CONFIRMED} AND "placedAt" > ${new Date(now.getTime() - WINDOW[provider])} AND attribution IS NOT NULL AND ${consent}
          AND NOT (attribution ? ${done}) AND NOT (attribution ? ${`browser:${provider}`}) AND COALESCE(attribution->>${taken}, '') < ${new Date(now.getTime() - AGAIN_AFTER).toISOString()}
        ORDER BY "placedAt" LIMIT ${BATCH} FOR UPDATE SKIP LOCKED) RETURNING id`;
    if (due.length === 0) continue;
    const secret = decryptSecret(row.credentialsEnc, label(row.storeId, provider));
    const origin = await getCanonicalOrigin(row.store);
    for (const { id: orderId } of due) {
      const order = await prisma.order.findUniqueOrThrow({ where: { id: orderId } });
      const seen = (order.attribution ?? {}) as Attribution;
      const result = provider === "GA4" ? await toGa4(order, seen, id, secret) : await toMetaServer(order, seen, id, secret, origin);
      if (result === "SENT") {
        count.sent += 1;
        // Address and browser were kept for this one message.
        await prisma.$executeRaw`UPDATE "Order" SET attribution = (attribution || jsonb_build_object(${done}::text, ${now.toISOString()}::text)) - ${taken}::text ${provider === "META_PIXEL" ? Prisma.sql`- 'address' - 'agent'` : Prisma.empty} WHERE id = ${orderId}`;
        continue;
      }
      count.failed += 1;
      if (result === "REFUSED") {
        // The to-do list shows it; saving a new key starts it again.
        await prisma.merchantIntegration.update({ where: { id: row.id }, data: { lastTestStatus: "ERROR", lastTestError: "Meta refused the access token or the pixel. Purchases are not sent from the server until you save a new token.", lastErrorAt: now } });
        break;
      }
    }
  }
  // Nobody needs these after the last day a message can go out.
  await prisma.$executeRaw`UPDATE "Order" SET attribution = attribution - 'address' - 'agent' WHERE "placedAt" < ${new Date(now.getTime() - WINDOW.META_PIXEL)} AND "placedAt" > ${new Date(now.getTime() - 40 * 24 * HOUR)} AND attribution ?| ARRAY['address', 'agent']`;
  return count;
}
