import { createHmac, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { prisma } from "@/lib/db";

const COOKIE_PREFIX = "shopit_shopper_";
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 30; // 30 days
const DEV_FALLBACK_SECRET = "shopit-dev-shopper-secret-do-not-use-in-prod";

export type ShopperSessionPayload = {
  sub: string; // customerId
  aud: string; // storeId
  phone: string;
  exp: number; // unix seconds
};

export function getShopperCookieName(storeId: string): string {
  return `${COOKIE_PREFIX}${storeId}`;
}

function getSigningKey(): Buffer {
  const baseSecret = process.env.SHOPPER_AUTH_SECRET || process.env.NEXTAUTH_SECRET;
  if (!baseSecret) {
    if (process.env.NODE_ENV === "production") {
      throw new Error("NEXTAUTH_SECRET or SHOPPER_AUTH_SECRET must be set in production.");
    }
    return createHmac("sha256", DEV_FALLBACK_SECRET).update("shopit-shopper-session-v1").digest();
  }
  return createHmac("sha256", baseSecret).update("shopit-shopper-session-v1").digest();
}

export function createShopperToken(
  input: { customerId: string; storeId: string; phone: string },
  ttlSeconds = SESSION_TTL_SECONDS
): string {
  const payload: ShopperSessionPayload = {
    sub: input.customerId,
    aud: input.storeId,
    phone: input.phone,
    exp: Math.floor(Date.now() / 1000) + ttlSeconds,
  };
  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const signature = createHmac("sha256", getSigningKey()).update(encoded).digest("base64url");
  return `${encoded}.${signature}`;
}

/**
 * Verifies a signed shopper cookie token and strictly enforces `aud === expectedStoreId`
 * (SEC-06: cross-store shopper session isolation).
 */
export function verifyShopperToken(
  token: string | undefined | null,
  expectedStoreId: string
): ShopperSessionPayload | null {
  if (!token || typeof token !== "string") return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [encoded, signature] = parts;
  if (!encoded || !signature) return null;

  const expectedSig = createHmac("sha256", getSigningKey()).update(encoded).digest("base64url");
  const sigBuf = Buffer.from(signature, "utf8");
  const expectedBuf = Buffer.from(expectedSig, "utf8");
  if (sigBuf.length !== expectedBuf.length || !timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }

  let payload: unknown;
  try {
    payload = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8"));
  } catch {
    return null;
  }

  if (!payload || typeof payload !== "object") return null;
  const p = payload as Partial<ShopperSessionPayload>;
  if (typeof p.sub !== "string" || !p.sub) return null;
  if (typeof p.aud !== "string" || p.aud !== expectedStoreId) return null;
  if (typeof p.phone !== "string" || !p.phone) return null;
  if (typeof p.exp !== "number" || p.exp <= Math.floor(Date.now() / 1000)) return null;

  return { sub: p.sub, aud: p.aud, phone: p.phone, exp: p.exp };
}

export async function setShopperSessionCookie(input: {
  customerId: string;
  storeId: string;
  phone: string;
}): Promise<void> {
  const token = createShopperToken(input);
  const cookieStore = await cookies();
  cookieStore.set(getShopperCookieName(input.storeId), token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: SESSION_TTL_SECONDS,
  });
}

export async function clearShopperSessionCookie(storeId: string): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.delete(getShopperCookieName(storeId));
}

export async function getShopperSession(storeId: string): Promise<ShopperSessionPayload | null> {
  try {
    const cookieStore = await cookies();
    const raw = cookieStore.get(getShopperCookieName(storeId))?.value;
    return verifyShopperToken(raw, storeId);
  } catch {
    return null;
  }
}

export async function getAuthenticatedShopper(storeId: string) {
  const session = await getShopperSession(storeId);
  if (!session) return null;
  const customer = await prisma.customer.findFirst({
    where: { id: session.sub, storeId },
  });
  return customer;
}

export function signOrderAccessToken(orderId: string, storeId: string): string {
  return createHmac("sha256", getSigningKey())
    .update(`order-access:${storeId}:${orderId}`)
    .digest("base64url");
}

export function verifyOrderAccessToken(orderId: string, storeId: string, token: string | null | undefined): boolean {
  if (!token) return false;
  const expected = signOrderAccessToken(orderId, storeId);
  const a = Buffer.from(token);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}
