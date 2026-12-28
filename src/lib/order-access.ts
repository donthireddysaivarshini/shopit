import { createHmac, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { deriveShopperKey, getAuthenticatedShopper } from "@/lib/shopper-auth";

/**
 * Who may open an order (AU-10, SF-ORD): the signed-in customer who owns it, or a browser that
 * placed it or opened its private link. An order id alone is never enough.
 */
const LINK_TTL_SECONDS = 60 * 60 * 24 * 90; // 90 days
const COOKIE_TTL_SECONDS = 60 * 60 * 24; // 24 hours
const MAX_ORDERS_IN_COOKIE = 5;

type LinkClaims = { p: "order-access"; o: string; s: string; v: number; exp: number };
type CookieClaims = { p: "order-cookie"; s: string; o: string[]; exp: number };

const now = () => Math.floor(Date.now() / 1000);

function sign(claims: LinkClaims | CookieClaims): string {
  const body = Buffer.from(JSON.stringify(claims), "utf8").toString("base64url");
  const mac = createHmac("sha256", deriveShopperKey(`shopit-${claims.p}-v1`)).update(body).digest("base64url");
  return `${body}.${mac}`;
}

function open<T extends LinkClaims | CookieClaims>(purpose: T["p"], token: string | null | undefined): T | null {
  const [body, mac, extra] = (token ?? "").split(".");
  if (!body || !mac || extra !== undefined) return null;
  const expected = createHmac("sha256", deriveShopperKey(`shopit-${purpose}-v1`)).update(body).digest();
  const given = Buffer.from(mac, "base64url");
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  try {
    const claims = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as T;
    return claims.p === purpose && typeof claims.exp === "number" && claims.exp > now() ? claims : null;
  } catch {
    return null;
  }
}

type OrderRef = { id: string; storeId: string; accessVersion: number };

/** Token for `/order/<id>/access?t=…`. Raising `Order.accessVersion` cancels every earlier link. */
export function createOrderAccessToken(order: OrderRef, ttlSeconds = LINK_TTL_SECONDS): string {
  return sign({ p: "order-access", o: order.id, s: order.storeId, v: order.accessVersion, exp: now() + ttlSeconds });
}

export function verifyOrderAccessToken(order: OrderRef, token: string | null | undefined): boolean {
  const claims = open<LinkClaims>("order-access", token);
  return Boolean(
    claims && claims.o === order.id && claims.s === order.storeId && claims.v === order.accessVersion
  );
}

const cookieName = (storeId: string) => `shopit_orders_${storeId}`;

async function readCookieOrders(storeId: string): Promise<string[]> {
  const raw = (await cookies()).get(cookieName(storeId))?.value;
  const claims = open<CookieClaims>("order-cookie", raw);
  return claims && claims.s === storeId && Array.isArray(claims.o) ? claims.o : [];
}

/** Lets this browser open the order for 24 hours. Call only where cookies may be written. */
export async function grantOrderAccess(storeId: string, orderId: string): Promise<void> {
  const others = (await readCookieOrders(storeId)).filter((id) => id !== orderId);
  const orders = [orderId, ...others].slice(0, MAX_ORDERS_IN_COOKIE);
  (await cookies()).set(
    cookieName(storeId),
    sign({ p: "order-cookie", s: storeId, o: orders, exp: now() + COOKIE_TTL_SECONDS }),
    {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: COOKIE_TTL_SECONDS,
    }
  );
}

export async function canAccessOrder(order: { id: string; storeId: string; customerId: string | null }): Promise<boolean> {
  if ((await readCookieOrders(order.storeId)).includes(order.id)) return true;
  if (!order.customerId) return false;
  const shopper = await getAuthenticatedShopper(order.storeId);
  return shopper?.id === order.customerId;
}

const INVOICE_STATUSES = new Set(["PAID", "FULFILLED", "DELIVERED"]);

/** Same rule for the button and for the download, so the button never leads to an error. */
export function isInvoiceAvailable(order: { status: string; paymentStatus: string }): boolean {
  if (["CANCELLED", "FAILED"].includes(order.status)) return false;
  return order.paymentStatus === "PAID" || INVOICE_STATUSES.has(order.status);
}
