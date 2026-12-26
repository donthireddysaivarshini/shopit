import { createHmac, timingSafeEqual } from "node:crypto";

export type PreviewTokenPayload = {
  storeId: string;
  revision: number;
  exp: number; // unix epoch seconds
};

function getPreviewSigningKey(): string {
  const key = process.env.NEXTAUTH_SECRET || process.env.AUTH_SECRET || "";
  if (key.length < 16) {
    throw new Error("Preview signing secret (NEXTAUTH_SECRET/AUTH_SECRET) must be configured.");
  }
  return key;
}

function base64UrlEncode(input: string): string {
  return Buffer.from(input, "utf8").toString("base64url");
}

function base64UrlDecode(input: string): string {
  return Buffer.from(input, "base64url").toString("utf8");
}

/**
 * Signs a short-lived, store-scoped shareable theme preview token (ADR-013).
 */
export function signPreviewToken(input: {
  storeId: string;
  revision: number;
  ttlSeconds?: number;
  nowSeconds?: number;
}): string {
  const now = input.nowSeconds ?? Math.floor(Date.now() / 1000);
  const ttl = Math.max(60, Math.min(input.ttlSeconds ?? 3600, 7 * 24 * 3600));
  const payload: PreviewTokenPayload = {
    storeId: input.storeId,
    revision: input.revision,
    exp: now + ttl,
  };
  const encoded = base64UrlEncode(JSON.stringify(payload));
  const sig = createHmac("sha256", getPreviewSigningKey()).update(encoded).digest("base64url");
  return `${encoded}.${sig}`;
}

/**
 * Verifies a shareable preview token, enforcing signature integrity, expiration,
 * and exact storeId match (prevents cross-tenant draft exposure).
 */
export function verifyPreviewToken(
  token: string,
  expectedStoreId: string,
  nowSeconds?: number
): { ok: true; payload: PreviewTokenPayload } | { ok: false; error: string } {
  const parts = token.split(".");
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    return { ok: false, error: "Malformed preview token." };
  }
  const [encoded, providedSig] = parts;
  const expectedSig = createHmac("sha256", getPreviewSigningKey()).update(encoded).digest("base64url");

  const a = Buffer.from(providedSig, "utf8");
  const b = Buffer.from(expectedSig, "utf8");
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    return { ok: false, error: "Invalid preview token signature." };
  }

  let parsed: PreviewTokenPayload;
  try {
    parsed = JSON.parse(base64UrlDecode(encoded)) as PreviewTokenPayload;
  } catch {
    return { ok: false, error: "Corrupted preview token payload." };
  }

  if (!parsed || typeof parsed.storeId !== "string" || typeof parsed.exp !== "number") {
    return { ok: false, error: "Invalid preview token claims." };
  }

  if (parsed.storeId !== expectedStoreId) {
    return { ok: false, error: "Preview token does not match this store." };
  }

  const now = nowSeconds ?? Math.floor(Date.now() / 1000);
  if (parsed.exp <= now) {
    return { ok: false, error: "Preview link has expired." };
  }

  return { ok: true, payload: parsed };
}
