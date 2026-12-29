import { createHash, randomInt, timingSafeEqual } from "node:crypto";
import { prisma } from "@/lib/db";
import { checkRateLimit } from "@/lib/rate-limit";
import { isPlatformEmailConfigured } from "@/lib/email/provider";
import { deliverSoon, queueEmail } from "@/lib/notifications/outbox";
import type { OtpPurpose } from "@/generated/prisma/client";

export interface OtpDeliveryResult {
  delivered: boolean;
  channel: "email" | "sms" | "mock";
}

export interface OtpProvider {
  send(target: string, code: string, purpose: OtpPurpose, challengeId: string, expiresAt: Date): Promise<OtpDeliveryResult>;
}

class MockOtpProvider implements OtpProvider {
  async send(target: string, code: string, purpose: OtpPurpose): Promise<OtpDeliveryResult> {
    if (process.env.NODE_ENV === "production" && process.env.DEV_EXPOSE_TOKENS !== "true") {
      return { delivered: false, channel: "mock" };
    }
    if (process.env.DEV_EXPOSE_TOKENS === "true") {
      console.info(`[OTP:MOCK] purpose=${purpose} target=${target} code=${code}`);
    }
    return { delivered: true, channel: "mock" };
  }
}

/** Emails go through the outbox, so a busy provider means a retry and not a lost code. */
class EmailOtpProvider implements OtpProvider {
  async send(target: string, code: string, purpose: OtpPurpose, challengeId: string, expiresAt: Date): Promise<OtpDeliveryResult> {
    if (!isPlatformEmailConfigured()) return { delivered: false, channel: "email" };
    const logId = await queueEmail(prisma, {
      type: purpose === "EMAIL_CHANGE" ? "EMAIL_CHANGE_CODE" : "VERIFY_EMAIL",
      vars: {},
      secrets: { code },
      to: target,
      dedupeKey: `otp:${challengeId}`,
      notAfter: expiresAt,
    });
    await deliverSoon(logId);
    return { delivered: true, channel: "email" };
  }
}

class Msg91SmsOtpProvider implements OtpProvider {
  async send(target: string, code: string, purpose: OtpPurpose): Promise<OtpDeliveryResult> {
    const authKey = process.env.MSG91_AUTH_KEY;
    const templateId = process.env.MSG91_TEMPLATE_ID;
    if (!authKey || !templateId) {
      return new MockOtpProvider().send(target, code, purpose);
    }
    const mobile = target.replace(/^\+/, "");
    const res = await fetch("https://control.msg91.com/api/v5/otp", {
      method: "POST",
      headers: { "Content-Type": "application/json", authkey: authKey },
      body: JSON.stringify({ template_id: templateId, mobile, otp: code }),
    });
    return { delivered: res.ok, channel: "sms" };
  }
}

export function getOtpProvider(target: string): OtpProvider {
  if (target.includes("@")) {
    return new EmailOtpProvider();
  }
  if (target.startsWith("+") && process.env.MSG91_AUTH_KEY && process.env.MSG91_TEMPLATE_ID) {
    return new Msg91SmsOtpProvider();
  }
  return new MockOtpProvider();
}

export function hashOtpCode(target: string, purpose: OtpPurpose, code: string): string {
  return createHash("sha256")
    .update(`${purpose}:${target.toLowerCase()}:${code}`)
    .digest("hex");
}

export type CreateOtpResult =
  | { ok: true; challengeId: string; devCode?: string }
  | { ok: false; error: string };

export async function issueOtpChallenge(input: {
  target: string;
  purpose: OtpPurpose;
  storeId?: string | null;
  ttlSeconds?: number;
}): Promise<CreateOtpResult> {
  const target = input.target.trim().toLowerCase();
  const limit = await checkRateLimit({
    key: `otp:send:${input.purpose}:${target}`,
    limit: 3,
    windowSeconds: 600,
  });
  if (!limit.allowed) {
    const retryAfterSeconds = Math.max(1, Math.ceil((limit.resetAt.getTime() - Date.now()) / 1000));
    return {
      ok: false,
      error: `Too many OTP requests. Please wait ${retryAfterSeconds}s before requesting another code.`,
    };
  }

  const code = String(randomInt(100000, 999999));
  const codeHash = hashOtpCode(target, input.purpose, code);
  const expiresAt = new Date(Date.now() + (input.ttlSeconds ?? 600) * 1000);

  // Invalidate older unconsumed challenges for the same target/purpose
  await prisma.otpChallenge.updateMany({
    where: {
      target,
      purpose: input.purpose,
      storeId: input.storeId ?? null,
      consumedAt: null,
    },
    data: { consumedAt: new Date() },
  });

  const challenge = await prisma.otpChallenge.create({
    data: {
      purpose: input.purpose,
      target,
      storeId: input.storeId ?? null,
      codeHash,
      expiresAt,
      maxAttempts: 5,
    },
  });

  const provider = getOtpProvider(target);
  const delivery = await provider.send(target, code, input.purpose, challenge.id, expiresAt);
  if (!delivery.delivered) {
    return { ok: false, error: "Could not deliver verification code. Please try again." };
  }

  return {
    ok: true,
    challengeId: challenge.id,
    devCode: process.env.DEV_EXPOSE_TOKENS === "true" ? code : undefined,
  };
}

export type VerifyOtpResult = { ok: true; target: string } | { ok: false; error: string };

export async function verifyOtpChallenge(input: {
  target: string;
  purpose: OtpPurpose;
  code: string;
  storeId?: string | null;
}): Promise<VerifyOtpResult> {
  const target = input.target.trim().toLowerCase();
  const normalizedCode = input.code.trim();
  if (!/^\d{6}$/.test(normalizedCode)) {
    return { ok: false, error: "Enter the 6-digit verification code." };
  }

  const challenge = await prisma.otpChallenge.findFirst({
    where: {
      target,
      purpose: input.purpose,
      storeId: input.storeId ?? null,
      consumedAt: null,
    },
    orderBy: { createdAt: "desc" },
  });

  if (!challenge) {
    return { ok: false, error: "No active verification code found. Please request a new code." };
  }
  if (challenge.expiresAt < new Date()) {
    return { ok: false, error: "Verification code has expired. Please request a new code." };
  }
  if (challenge.attempts >= challenge.maxAttempts) {
    return { ok: false, error: "Maximum verification attempts exceeded. Please request a new code." };
  }

  const expectedBuf = Buffer.from(challenge.codeHash, "hex");
  const candidateBuf = Buffer.from(hashOtpCode(target, input.purpose, normalizedCode), "hex");
  const matches = expectedBuf.length === candidateBuf.length && timingSafeEqual(expectedBuf, candidateBuf);

  if (!matches) {
    await prisma.otpChallenge.update({
      where: { id: challenge.id },
      data: { attempts: { increment: 1 } },
    });
    const remaining = challenge.maxAttempts - (challenge.attempts + 1);
    return {
      ok: false,
      error: remaining > 0 ? `Incorrect code. ${remaining} attempt(s) remaining.` : "Incorrect code. Please request a new one.",
    };
  }

  await prisma.otpChallenge.update({
    where: { id: challenge.id },
    data: { consumedAt: new Date() },
  });

  return { ok: true, target };
}
