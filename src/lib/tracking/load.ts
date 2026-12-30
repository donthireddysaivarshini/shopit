import { cache } from "react";
import { prisma } from "@/lib/db";
import { readPrivacySettings } from "@/lib/store-settings";
import { readTrackerId, TRACKERS, type TagIds, type TrackerKey } from "./providers";

/** Ids of the connected services, checked again before they reach a page (IN-28). */
export const loadTrackers = cache(async (storeId: string): Promise<Partial<Record<TrackerKey, string>>> => {
  const rows = await prisma.merchantIntegration.findMany({ where: { storeId, category: "ANALYTICS", isEnabled: true }, select: { provider: true, publicConfig: true } });
  return Object.fromEntries(rows.flatMap((r) => {
    if (!(r.provider in TRACKERS)) return [];
    const id = readTrackerId(r.provider as TrackerKey, (r.publicConfig as { id?: unknown } | null)?.id);
    return id ? [[r.provider, id]] : [];
  }));
});

/** Google Analytics gets each sale from one place only: the server, when there is a key for it. */
export async function ga4FromServer(storeId: string): Promise<boolean> {
  return (await prisma.merchantIntegration.count({ where: { storeId, provider: "GA4", isEnabled: true, credentialsEnc: { not: "" } } })) > 0;
}

export type Tags = { ids: TagIds; needsConsent: boolean; ga4Server: boolean };
/** What the browser may load; null when nothing is connected. With Tag Manager, Google Analytics is left to it (IN-26). */
export async function loadTags(store: { id: string; settings: unknown }): Promise<Tags | null> {
  const { SEARCH_CONSOLE: _code, ...ids } = await loadTrackers(store.id);
  void _code;
  if (ids.GTM) delete ids.GA4;
  return Object.keys(ids).length > 0 ? { ids, needsConsent: readPrivacySettings(store.settings).cookieConsent === "REQUIRED", ga4Server: Boolean(ids.GA4) && (await ga4FromServer(store.id)) } : null;
}
