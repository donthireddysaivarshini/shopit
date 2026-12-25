import { createHmac, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";

const ADMIN_COOKIE_NAME = "shopit_admin_session";
const ADMIN_SESSION_TTL_SECONDS = 60 * 60 * 8; // 8 hours
const DEV_FALLBACK_SECRET = "shopit-dev-admin-secret-do-not-use-in-prod";

export type AdminSessionPayload = {
  sub: string;
  role: string;
  aud: "shopit_admin";
  exp: number;
};

function getAdminSigningKey(): Buffer {
  const base = process.env.ADMIN_AUTH_SECRET || process.env.NEXTAUTH_SECRET;
  if (!base) {
    if (process.env.NODE_ENV === "production") {
      throw new Error("ADMIN_AUTH_SECRET or NEXTAUTH_SECRET must be set in production.");
    }
    return createHmac("sha256", DEV_FALLBACK_SECRET).update("shopit-admin-session-v1").digest();
  }
  return createHmac("sha256", base).update("shopit-admin-session-v1").digest();
}

export function createAdminToken(adminUserId: string, role: string, ttlSeconds = ADMIN_SESSION_TTL_SECONDS): string {
  const payload: AdminSessionPayload = {
    sub: adminUserId,
    role,
    aud: "shopit_admin",
    exp: Math.floor(Date.now() / 1000) + ttlSeconds,
  };
  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = createHmac("sha256", getAdminSigningKey()).update(encoded).digest("base64url");
  return `${encoded}.${sig}`;
}

export function verifyAdminToken(token: string | undefined | null): AdminSessionPayload | null {
  if (!token || typeof token !== "string") return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  if (!encoded || !sig) return null;

  const expectedSig = createHmac("sha256", getAdminSigningKey()).update(encoded).digest("base64url");
  const a = Buffer.from(sig, "utf8");
  const b = Buffer.from(expectedSig, "utf8");
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;

  try {
    const p = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")) as Partial<AdminSessionPayload>;
    if (p.aud !== "shopit_admin" || typeof p.sub !== "string" || typeof p.role !== "string") return null;
    if (typeof p.exp !== "number" || p.exp <= Math.floor(Date.now() / 1000)) return null;
    return { sub: p.sub, role: p.role, aud: "shopit_admin", exp: p.exp };
  } catch {
    return null;
  }
}

function base32Decode(raw: string): Buffer {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  const clean = raw.toUpperCase().replace(/=+$/, "").replace(/\s+/g, "");
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (const ch of clean) {
    const idx = alphabet.indexOf(ch);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

/** RFC 6238 TOTP code generator/verifier (6 digits, 30s window, ±1 step drift). */
export function generateTotpCode(base32Secret: string, timestampMs = Date.now()): string {
  const key = base32Decode(base32Secret);
  const counter = Math.floor(timestampMs / 1000 / 30);
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64BE(BigInt(counter));
  const hmac = createHmac("sha1", key).update(buf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const binCode =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);
  return String(binCode % 1_000_000).padStart(6, "0");
}

export function verifyTotpCode(base32Secret: string, candidateCode: string, nowMs = Date.now()): boolean {
  const clean = candidateCode.trim();
  if (!/^\d{6}$/.test(clean)) return false;
  for (const drift of [-30_000, 0, 30_000]) {
    const expected = generateTotpCode(base32Secret, nowMs + drift);
    if (timingSafeEqual(Buffer.from(clean, "utf8"), Buffer.from(expected, "utf8"))) {
      return true;
    }
  }
  return false;
}

export async function setAdminSessionCookie(adminUserId: string, role: string): Promise<void> {
  const token = createAdminToken(adminUserId, role);
  const store = await cookies();
  store.set(ADMIN_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: ADMIN_SESSION_TTL_SECONDS,
  });
}

export async function clearAdminSessionCookie(): Promise<void> {
  const store = await cookies();
  store.delete(ADMIN_COOKIE_NAME);
}

export async function requireAdmin() {
  const store = await cookies();
  const raw = store.get(ADMIN_COOKIE_NAME)?.value;
  const session = verifyAdminToken(raw);
  if (!session) {
    redirect("/admin/login");
  }
  const admin = await prisma.adminUser.findFirst({
    where: { id: session.sub, isActive: true },
    select: { id: true, email: true, name: true, role: true },
  });
  if (!admin) {
    redirect("/admin/login");
  }
  return admin;
}
