import { createHash, timingSafeEqual } from "crypto";

/**
 * PhonePe's checksum scheme (PG Standard Checkout, salt-key based):
 *   X-VERIFY = sha256(base64Payload + endpointPath + saltKey) + "###" + saltIndex
 * The same formula (without the payload) verifies inbound webhook signatures:
 *   X-VERIFY = sha256(base64Body + saltKey) + "###" + saltIndex
 * VERIFY AGAINST CURRENT PHONEPE DOCS BEFORE GOING LIVE — PhonePe has migrated
 * newer products (Standard Checkout v2 / Subscriptions) to OAuth bearer tokens
 * instead of salt checksums; this file is the single place to update if that applies.
 */

export function sha256Hex(input: string): string {
  return createHash("sha256").update(input).digest("hex");
}

export function buildChecksum(payload: string, saltKey: string, saltIndex: string): string {
  return `${sha256Hex(payload + saltKey)}###${saltIndex}`;
}

export function verifyChecksum(
  payload: string,
  saltKey: string,
  receivedChecksum: string,
  expectedSaltIndex?: string
): boolean {
  const parts = receivedChecksum.split("###");
  if (parts.length !== 2) return false;
  const [hash, index] = parts;
  if (!hash || !index) return false;
  if (expectedSaltIndex && index !== expectedSaltIndex) return false;

  const expectedHash = sha256Hex(payload + saltKey);
  const hashBuf = Buffer.from(hash, "utf8");
  const expectedBuf = Buffer.from(expectedHash, "utf8");
  if (hashBuf.length !== expectedBuf.length) return false;
  return timingSafeEqual(hashBuf, expectedBuf);
}
