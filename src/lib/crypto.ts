import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

const ALGORITHM = "aes-256-gcm";
const IV_BYTES = 12;
const KEY_BYTES = 32;

function decodeKey(raw: string, varName: string): Buffer {
  const trimmed = raw.trim();
  let key: Buffer;
  if (/^[0-9a-fA-F]{64}$/.test(trimmed)) {
    key = Buffer.from(trimmed, "hex");
  } else {
    key = Buffer.from(trimmed, "base64");
  }
  if (key.length !== KEY_BYTES) {
    throw new Error(`${varName} must decode to exactly 32 bytes (64 hex chars or 44-char base64).`);
  }
  return key;
}

function getKeyRegistry(): { activeVersion: string; keys: Record<string, Buffer> } {
  const keys: Record<string, Buffer> = {};

  if (process.env.INTEGRATION_ENCRYPTION_KEY) {
    keys.v1 = decodeKey(process.env.INTEGRATION_ENCRYPTION_KEY, "INTEGRATION_ENCRYPTION_KEY");
  }
  if (process.env.INTEGRATION_ENCRYPTION_KEY_V2) {
    keys.v2 = decodeKey(process.env.INTEGRATION_ENCRYPTION_KEY_V2, "INTEGRATION_ENCRYPTION_KEY_V2");
  }

  const activeVersion = process.env.INTEGRATION_ENCRYPTION_ACTIVE_VERSION || (keys.v2 ? "v2" : "v1");
  if (!keys[activeVersion]) {
    throw new Error(
      `Missing active encryption key for version "${activeVersion}". Set INTEGRATION_ENCRYPTION_KEY.`
    );
  }

  return { activeVersion, keys };
}

/**
 * Encrypts plaintext with AES-256-GCM and binds optional AAD (e.g. "storeId:provider")
 * so ciphertexts cannot be transplanted across tenants or providers.
 * Output format: "<version>:<ivHex>:<authTagHex>:<ciphertextHex>"
 */
export function encryptSecret(plaintext: string, aad?: string): string {
  const { activeVersion, keys } = getKeyRegistry();
  const key = keys[activeVersion];
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv(ALGORITHM, key, iv);

  if (aad) {
    cipher.setAAD(Buffer.from(aad, "utf8"));
  }

  const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const authTag = cipher.getAuthTag();

  return `${activeVersion}:${iv.toString("hex")}:${authTag.toString("hex")}:${ciphertext.toString("hex")}`;
}

export function decryptSecret(payload: string, aad?: string): string {
  const parts = payload.split(":");
  if (parts.length !== 4) {
    throw new Error("Invalid encrypted secret format.");
  }
  const [version, ivHex, tagHex, ciphertextHex] = parts;
  const { keys } = getKeyRegistry();
  const key = keys[version];
  if (!key) {
    throw new Error(`Unknown encryption key version "${version}".`);
  }

  const iv = Buffer.from(ivHex, "hex");
  const authTag = Buffer.from(tagHex, "hex");
  const ciphertext = Buffer.from(ciphertextHex, "hex");

  const decipher = createDecipheriv(ALGORITHM, key, iv);
  decipher.setAuthTag(authTag);
  if (aad) {
    decipher.setAAD(Buffer.from(aad, "utf8"));
  }

  const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return decrypted.toString("utf8");
}

export function maskSecret(value: string, visibleChars = 4): string {
  const trimmed = value.trim();
  if (!trimmed) return "";
  if (trimmed.length <= visibleChars) return "••••";
  return `••••${trimmed.slice(-visibleChars)}`;
}
