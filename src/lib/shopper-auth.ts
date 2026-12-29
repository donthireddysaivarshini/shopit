import { createHmac, timingSafeEqual } from "node:crypto";
import { cache } from "react";
import { cookies } from "next/headers";
import type { Customer } from "@/generated/prisma/client";
import { prisma } from "@/lib/db";

/**
 * Sessions of shoppers (AUTHENTICATION §4.1). The cookie belongs to one host and names one store; every
 * request checks both, and the session number in the database, so a session can be ended at any time.
 */
const SESSION_SECONDS = 60 * 60 * 24 * 30;
const RENEW_AFTER_SECONDS = 60 * 60 * 24;
const DEV_FALLBACK_SECRET = "shopit-dev-shopper-secret-do-not-use-in-prod";

type SessionClaims = { sub: string; aud: string; v: number; exp: number };

const isSecure = () => process.env.NODE_ENV === "production";
/** "__Host-" makes browsers refuse the cookie from any other host; it needs HTTPS. */
const cookiePrefix = () => (isSecure() ? "__Host-shopper_" : "shopper_");
export const getShopperCookieName = (storeId: string): string => `${cookiePrefix()}${storeId}`;

/** One secret, a separate key per purpose, so a token for one purpose never works for another. */
export function deriveShopperKey(purpose: string): Buffer {
  const baseSecret = process.env.SHOPPER_AUTH_SECRET || process.env.NEXTAUTH_SECRET;
  if (!baseSecret) {
    if (process.env.NODE_ENV === "production") {
      throw new Error("NEXTAUTH_SECRET or SHOPPER_AUTH_SECRET must be set in production.");
    }
    return createHmac("sha256", DEV_FALLBACK_SECRET).update(purpose).digest();
  }
  return createHmac("sha256", baseSecret).update(purpose).digest();
}

const nowSeconds = () => Math.floor(Date.now() / 1000);
const sign = (body: string) => createHmac("sha256", deriveShopperKey("shopit-shopper-session-v2")).update(body).digest();

export function createShopperToken(input: { customerId: string; storeId: string; sessionVersion: number }, ttlSeconds = SESSION_SECONDS): string {
  const claims: SessionClaims = { sub: input.customerId, aud: input.storeId, v: input.sessionVersion, exp: nowSeconds() + ttlSeconds };
  const body = Buffer.from(JSON.stringify(claims), "utf8").toString("base64url");
  return `${body}.${sign(body).toString("base64url")}`;
}

export function verifyShopperToken(token: string | undefined | null, expectedStoreId: string): SessionClaims | null {
  const [body, mac, extra] = (token ?? "").split(".");
  if (!body || !mac || extra !== undefined) return null;
  const [expected, given] = [sign(body), Buffer.from(mac, "base64url")];
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  try {
    const c = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as Partial<SessionClaims>;
    const valid = typeof c.sub === "string" && c.sub !== "" && c.aud === expectedStoreId && typeof c.v === "number" && typeof c.exp === "number" && c.exp > nowSeconds();
    return valid ? (c as SessionClaims) : null;
  } catch {
    return null;
  }
}

export const shopperCookieOptions = () => ({ httpOnly: true, sameSite: "lax" as const, secure: isSecure(), path: "/", maxAge: SESSION_SECONDS });

export async function setShopperSessionCookie(customer: Pick<Customer, "id" | "storeId" | "sessionVersion">): Promise<void> {
  const token = createShopperToken({ customerId: customer.id, storeId: customer.storeId, sessionVersion: customer.sessionVersion });
  (await cookies()).set(getShopperCookieName(customer.storeId), token, shopperCookieOptions());
}

export async function clearShopperSessionCookie(storeId: string): Promise<void> {
  (await cookies()).set(getShopperCookieName(storeId), "", { ...shopperCookieOptions(), maxAge: 0 });
}

/** A session in use starts its 30 days again, at most once a day. Called by the proxy. */
export function renewedShopperCookies(all: { name: string; value: string }[]): { name: string; value: string }[] {
  return all.flatMap(({ name, value }) => {
    if (!name.startsWith(cookiePrefix())) return [];
    const claims = verifyShopperToken(value, name.slice(cookiePrefix().length));
    if (!claims || claims.exp - nowSeconds() > SESSION_SECONDS - RENEW_AFTER_SECONDS) return [];
    return [{ name, value: createShopperToken({ customerId: claims.sub, storeId: claims.aud, sessionVersion: claims.v }) }];
  });
}

const loadShopper = cache(async (storeId: string, token: string): Promise<Customer | null> => {
  const claims = verifyShopperToken(token, storeId);
  if (!claims) return null;
  const customer = await prisma.customer.findFirst({ where: { id: claims.sub, storeId, hasAccount: true, status: "ACTIVE", deletedAt: null } });
  return customer?.sessionVersion === claims.v ? customer : null;
});

/** The signed-in customer of this store, or null. */
export async function getAuthenticatedShopper(storeId: string): Promise<Customer | null> {
  let token: string | undefined;
  try {
    token = (await cookies()).get(getShopperCookieName(storeId))?.value;
  } catch {
    return null; // Outside a request.
  }
  return token ? loadShopper(storeId, token) : null;
}
