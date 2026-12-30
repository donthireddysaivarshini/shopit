import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import type { Prisma } from "@/generated/prisma/client";
import { decryptSecret, encryptSecret } from "@/lib/crypto";
import { prisma } from "@/lib/db";

/**
 * Sign-in of the Shopit team (ADR-030, AU §5): own cookie, own secret, own host. 8 hours at most, 30
 * minutes without use, and nothing opens before an authenticator app is connected.
 */
export const ADMIN_COOKIE = "shopit_admin_session";
const ENROL_COOKIE = "shopit_admin_enrol";
const MAX_SECONDS = 8 * 3600;
const IDLE_SECONDS = 30 * 60;
const ENROL_SECONDS = 15 * 60;

export const ADMIN_ROLES = ["SUPER_ADMIN", "SUPPORT", "FINANCE"] as const;
export type AdminRole = (typeof ADMIN_ROLES)[number];
/** STORES: suspend, support view, notes. MONEY: trials, plans given by hand, codes. PLATFORM: everything that affects all stores or the team. */
export type AdminRight = "READ" | "STORES" | "MONEY" | "PLATFORM";
const RIGHTS: Record<AdminRole, readonly AdminRight[]> = { SUPER_ADMIN: ["READ", "STORES", "MONEY", "PLATFORM"], SUPPORT: ["READ", "STORES"], FINANCE: ["READ", "MONEY"] };
export const adminMay = (role: string, right: AdminRight): boolean => (RIGHTS[role as AdminRole] ?? []).includes(right);

export type AdminSessionPayload = { sub: string; aud: "shopit_admin" | "shopit_admin_enrol" | "shopit_support_view"; /** First moment of the session. */ iat: number; exp: number };

function signingKey(): Buffer {
  const base = process.env.ADMIN_AUTH_SECRET || process.env.NEXTAUTH_SECRET;
  if (!base && process.env.NODE_ENV === "production") throw new Error("ADMIN_AUTH_SECRET must be set in production.");
  return createHmac("sha256", base || "shopit-dev-admin-secret-do-not-use-in-prod").update("shopit-admin-session-v2").digest();
}
const seconds = () => Math.floor(Date.now() / 1000);
const sign = (body: string) => createHmac("sha256", signingKey()).update(body).digest();

export function createAdminToken(sub: string, aud: AdminSessionPayload["aud"] = "shopit_admin", ttlSeconds = IDLE_SECONDS, iat = seconds()): string {
  const body = Buffer.from(JSON.stringify({ sub, aud, iat, exp: Math.min(seconds() + ttlSeconds, iat + MAX_SECONDS) } satisfies AdminSessionPayload)).toString("base64url");
  return `${body}.${sign(body).toString("base64url")}`;
}
export function verifyAdminToken(token: string | undefined | null, aud: AdminSessionPayload["aud"] = "shopit_admin"): AdminSessionPayload | null {
  const [body, mac, extra] = (token ?? "").split(".");
  if (!body || !mac || extra !== undefined) return null;
  const [expected, given] = [sign(body), Buffer.from(mac, "base64url")];
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  try {
    const p = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as AdminSessionPayload;
    return p.aud === aud && typeof p.sub === "string" && p.sub !== "" && p.exp > seconds() && p.iat + MAX_SECONDS > seconds() ? p : null;
  } catch {
    return null;
  }
}

export const adminCookieOptions = (maxAge: number) => ({ httpOnly: true, sameSite: "strict" as const, secure: process.env.NODE_ENV === "production", path: "/", maxAge });
/** Every page view moves the end of the session, up to 8 hours after signing in. Null: nothing to renew. */
export function renewedAdminCookie(raw: string | undefined): { value: string; maxAge: number } | null {
  const session = verifyAdminToken(raw);
  return session ? { value: createAdminToken(session.sub, "shopit_admin", IDLE_SECONDS, session.iat), maxAge: IDLE_SECONDS } : null;
}

// ---------- Codes ----------

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const base32Encode = (bytes: Buffer) => [...bytes].map((b) => b.toString(2).padStart(8, "0")).join("").match(/.{1,5}/g)!.map((bits) => ALPHABET[parseInt(bits.padEnd(5, "0"), 2)]).join("");
function base32Decode(raw: string): Buffer {
  const bits = [...raw.toUpperCase()].map((c) => ALPHABET.indexOf(c)).filter((i) => i >= 0).map((i) => i.toString(2).padStart(5, "0")).join("");
  return Buffer.from((bits.match(/.{8}/g) ?? []).map((b) => parseInt(b, 2)));
}
export const newTotpSecret = (): string => base32Encode(randomBytes(20));

/** RFC 6238: 6 digits, 30 seconds. */
export function generateTotpCode(base32Secret: string, timestampMs = Date.now()): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(timestampMs / 30_000)));
  const mac = createHmac("sha1", base32Decode(base32Secret)).update(counter).digest();
  const offset = mac[mac.length - 1] & 0x0f;
  return String((mac.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}
/** One step of 30 seconds earlier or later is accepted, for clocks that differ a little. */
export function verifyTotpCode(base32Secret: string, candidate: string, nowMs = Date.now()): boolean {
  const code = candidate.replace(/\s/g, "");
  return /^\d{6}$/.test(code) && [-30_000, 0, 30_000].some((drift) => timingSafeEqual(Buffer.from(code), Buffer.from(generateTotpCode(base32Secret, nowMs + drift))));
}

export const hashRecoveryCode = (code: string): string => createHash("sha256").update(code.toUpperCase().replace(/[^A-Z2-7]/g, "")).digest("hex");
/** Ten codes of 80 bits, shown once. */
export const newRecoveryCodes = (): string[] => Array.from({ length: 10 }, () => base32Encode(randomBytes(10)).match(/.{4}/g)!.join("-"));

export const totpContext = (adminId: string) => `admin:${adminId}`;
export const readTotpSecret = (admin: { id: string; totpSecretEnc: string | null }): string => decryptSecret(admin.totpSecretEnc!, totpContext(admin.id));

// ---------- Sessions ----------

export async function setAdminSessionCookie(adminUserId: string): Promise<void> {
  (await cookies()).set(ADMIN_COOKIE, createAdminToken(adminUserId), adminCookieOptions(IDLE_SECONDS));
}
export async function clearAdminSessionCookie(): Promise<void> {
  const jar = await cookies();
  jar.delete(ADMIN_COOKIE);
  jar.delete(ENROL_COOKIE);
}

/** Password was right, no authenticator app yet: only the page for connecting one opens. The key waits in the cookie, encrypted. */
export async function startEnrolment(adminUserId: string): Promise<void> {
  const secret = encryptSecret(newTotpSecret(), totpContext(adminUserId));
  (await cookies()).set(ENROL_COOKIE, `${createAdminToken(adminUserId, "shopit_admin_enrol", ENROL_SECONDS)}|${secret}`, adminCookieOptions(ENROL_SECONDS));
}
export async function readEnrolment(): Promise<{ admin: { id: string; email: string }; secret: string } | null> {
  const [token, sealed] = ((await cookies()).get(ENROL_COOKIE)?.value ?? "").split("|");
  const session = verifyAdminToken(token, "shopit_admin_enrol");
  if (!session || !sealed) return null;
  const admin = await prisma.adminUser.findFirst({ where: { id: session.sub, isActive: true, totpSecretEnc: null }, select: { id: true, email: true } });
  return admin && { admin, secret: decryptSecret(sealed, totpContext(admin.id)) };
}
export async function endEnrolment(): Promise<void> {
  (await cookies()).delete(ENROL_COOKIE);
}

export class AdminForbiddenError extends Error {}

/** Asks the database each time: switching an administrator off works at once. */
export async function requireAdmin(right: AdminRight = "READ") {
  const session = verifyAdminToken((await cookies()).get(ADMIN_COOKIE)?.value);
  const admin = session && (await prisma.adminUser.findFirst({ where: { id: session.sub, isActive: true, totpSecretEnc: { not: null } }, select: { id: true, email: true, name: true, role: true } }));
  if (!admin) redirect("/admin/login");
  if (!adminMay(admin.role, right)) throw new AdminForbiddenError("Your role does not allow this.");
  return admin;
}

/** Everything an administrator does is written down (AC-ADM-01), in the same transaction as the change. */
export async function auditAdmin(db: Prisma.TransactionClient | typeof prisma, adminUserId: string, action: string, targetType: string, targetId: string | null, metadata?: Prisma.InputJsonValue): Promise<void> {
  await db.adminAuditLog.create({ data: { adminUserId, action, targetType, targetId, metadata } });
}
