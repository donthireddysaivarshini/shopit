import { randomBytes } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { decryptSecret, encryptSecret, maskSecret } from "@/lib/crypto";

describe("AES-256-GCM credential encryption (Phase 2)", () => {
  const keyV1 = randomBytes(32).toString("hex");
  const keyV2 = randomBytes(32).toString("base64");

  it("encrypts and decrypts secrets with AAD binding", () => {
    vi.stubEnv("INTEGRATION_ENCRYPTION_KEY", keyV1);

    const ciphertext = encryptSecret("rzp_live_secret_1234", "store_a:RAZORPAY");
    expect(ciphertext.startsWith("v1:")).toBe(true);
    expect(ciphertext).not.toContain("rzp_live_secret_1234");

    expect(decryptSecret(ciphertext, "store_a:RAZORPAY")).toBe("rzp_live_secret_1234");
    expect(() => decryptSecret(ciphertext, "store_b:RAZORPAY")).toThrow();
  });

  it("detects ciphertext or authTag tampering", () => {
    vi.stubEnv("INTEGRATION_ENCRYPTION_KEY", keyV1);

    const ciphertext = encryptSecret("secret-token", "store_a:DELHIVERY");
    const parts = ciphertext.split(":");
    // Flip last hex char of ciphertext
    const last = parts[3].slice(-1) === "a" ? "b" : "a";
    parts[3] = parts[3].slice(0, -1) + last;

    expect(() => decryptSecret(parts.join(":"), "store_a:DELHIVERY")).toThrow();
  });

  it("supports zero-downtime key rotation (v1 decryptable after switching active to v2)", () => {
    vi.stubEnv("INTEGRATION_ENCRYPTION_KEY", keyV1);
    const oldCiphertext = encryptSecret("legacy-secret", "store_1:SHIPROCKET");

    vi.stubEnv("INTEGRATION_ENCRYPTION_KEY_V2", keyV2);
    vi.stubEnv("INTEGRATION_ENCRYPTION_ACTIVE_VERSION", "v2");

    const newCiphertext = encryptSecret("new-secret", "store_1:SHIPROCKET");
    expect(newCiphertext.startsWith("v2:")).toBe(true);

    expect(decryptSecret(oldCiphertext, "store_1:SHIPROCKET")).toBe("legacy-secret");
    expect(decryptSecret(newCiphertext, "store_1:SHIPROCKET")).toBe("new-secret");
  });

  it("fails fast on missing or invalid key length", () => {
    vi.stubEnv("INTEGRATION_ENCRYPTION_KEY", "too-short");
    expect(() => encryptSecret("x")).toThrow(/32 bytes/i);
  });

  it("masks secrets showing only trailing characters", () => {
    expect(maskSecret("rzp_live_9876")).toBe("••••9876");
    expect(maskSecret("abc")).toBe("••••");
    expect(maskSecret("")).toBe("");
  });
});
