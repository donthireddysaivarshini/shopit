import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

/** Signed keys of private preview links (ADR-013 B). Server only. */
export const PREVIEW_COOKIE = "shopit_preview";
export const PREVIEW_LINK_SECONDS = 24 * 60 * 60;
export const newPreviewSecret = () => randomBytes(24).toString("base64url");

function signature(payload: string, storeSecret: string): Buffer {
  const platformKey = process.env.NEXTAUTH_SECRET || process.env.AUTH_SECRET || "";
  if (platformKey.length < 16) throw new Error("NEXTAUTH_SECRET must be configured.");
  return createHmac("sha256", `${platformKey}:${storeSecret}`).update(`preview:${payload}`).digest();
}

/** The key names the store and its end, and says nothing about the dashboard. */
export function signPreviewKey(storeId: string, storeSecret: string, now = Date.now()): { key: string; expiresAt: Date } {
  const expires = Math.floor(now / 1000) + PREVIEW_LINK_SECONDS;
  const payload = `${storeId}.${expires}`;
  return { key: `${payload}.${signature(payload, storeSecret).toString("base64url")}`, expiresAt: new Date(expires * 1000) };
}

export function isValidPreviewKey(key: string | undefined, store: { id: string; previewSecret: string | null }, now = Date.now()): boolean {
  if (!key || !store.previewSecret) return false;
  const [storeId, expires, given, ...rest] = key.split(".");
  if (rest.length > 0 || !given || storeId !== store.id || !/^\d{10}$/.test(expires) || Number(expires) * 1000 <= now) return false;
  const [expected, actual] = [signature(`${storeId}.${expires}`, store.previewSecret), Buffer.from(given, "base64url")];
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}
