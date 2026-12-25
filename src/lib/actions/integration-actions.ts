"use server";

import { randomBytes } from "node:crypto";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { ForbiddenError, requireStorePermission } from "@/lib/dal";
import { logActivity } from "@/lib/audit";
import {
  buildPaymentAdapter,
  computeCredentialMask,
  encryptIntegrationCredentials,
  encryptWebhookSecret,
  getDecryptedPaymentIntegration,
  SUPPORTED_PAYMENT_PROVIDERS,
} from "@/lib/payments/integrations";
import type { CodSettings, PaymentProviderKey } from "@/lib/payments/types";

export type IntegrationFormState = {
  error: string | null;
  success: string | null;
};

export async function savePaymentIntegrationAction(
  storeId: string,
  providerRaw: string,
  _prev: IntegrationFormState,
  formData: FormData
): Promise<IntegrationFormState> {
  let actorId: string;
  try {
    const ctx = await requireStorePermission(storeId, "INTEGRATIONS_WRITE");
    actorId = ctx.user.id;
  } catch (err) {
    if (err instanceof ForbiddenError) return { error: err.message, success: null };
    throw err;
  }

  const provider = providerRaw.toUpperCase() as PaymentProviderKey;
  if (!SUPPORTED_PAYMENT_PROVIDERS.includes(provider)) {
    return { error: "Unsupported payment provider.", success: null };
  }
  if (provider === "MOCK" && process.env.NODE_ENV === "production") {
    return { error: "Mock gateway cannot be enabled in production.", success: null };
  }

  const isEnabled = formData.get("isEnabled") === "on" || formData.get("isEnabled") === "true";
  const isTestMode = formData.get("isTestMode") !== "false";

  const existing = await prisma.merchantIntegration.findUnique({
    where: { storeId_provider: { storeId, provider } },
  });

  if (provider === "COD") {
    const feeRupees = Number(formData.get("feeRupees") ?? 0);
    const minRupees = Number(formData.get("minOrderRupees") ?? 0);
    const maxRupees = Number(formData.get("maxOrderRupees") ?? 0);
    if (!Number.isFinite(feeRupees) || feeRupees < 0 || !Number.isFinite(minRupees) || minRupees < 0 || !Number.isFinite(maxRupees) || maxRupees < 0) {
      return { error: "COD amounts must be 0 or greater.", success: null };
    }
    const settings: CodSettings = {
      feeInPaise: Math.round(feeRupees * 100),
      minOrderInPaise: Math.round(minRupees * 100),
      maxOrderInPaise: maxRupees > 0 ? Math.round(maxRupees * 100) : undefined,
      requireOtp: formData.get("requireOtp") === "on",
    };

    await prisma.merchantIntegration.upsert({
      where: { storeId_provider: { storeId, provider: "COD" } },
      create: {
        storeId,
        provider: "COD",
        category: "PAYMENT",
        isEnabled,
        isTestMode: false,
        credentialsEnc: "",
        credentialMask: "Cash on Delivery",
        settings,
      },
      update: { isEnabled, settings, credentialMask: "Cash on Delivery" },
    });

    await logActivity({
      storeId,
      actorUserId: actorId,
      action: "INTEGRATION_SAVED",
      entityType: "MerchantIntegration",
      metadata: { provider: "COD", isEnabled },
    });

    revalidatePath(`/dashboard/stores/${storeId}/integrations`);
    return { error: null, success: "COD settings saved." };
  }

  let credentials: Record<string, unknown> = {};
  if (provider === "RAZORPAY") {
    const keyId = String(formData.get("keyId") ?? "").trim();
    const keySecret = String(formData.get("keySecret") ?? "").trim();
    const webhookSecret = String(formData.get("webhookSecret") ?? "").trim();
    if (!existing && (!keyId || !keySecret)) {
      return { error: "Razorpay Key ID and Key Secret are required.", success: null };
    }
    const prev = existing?.credentialsEnc
      ? (await getDecryptedPaymentIntegration(storeId, "RAZORPAY"))?.credentials ?? {}
      : {};
    credentials = {
      keyId: keyId || prev.keyId || "",
      keySecret: keySecret || prev.keySecret || "",
      webhookSecret: webhookSecret || prev.webhookSecret || "",
    };
  } else if (provider === "PHONEPE") {
    const clientId = String(formData.get("clientId") ?? "").trim();
    const clientSecret = String(formData.get("clientSecret") ?? "").trim();
    const clientVersion = String(formData.get("clientVersion") ?? "1").trim();
    const webhookUsername = String(formData.get("webhookUsername") ?? "").trim();
    const webhookPassword = String(formData.get("webhookPassword") ?? "").trim();
    if (!existing && (!clientId || !clientSecret)) {
      return { error: "PhonePe Client ID and Client Secret are required.", success: null };
    }
    const prev = existing?.credentialsEnc
      ? (await getDecryptedPaymentIntegration(storeId, "PHONEPE"))?.credentials ?? {}
      : {};
    credentials = {
      clientId: clientId || prev.clientId || "",
      clientSecret: clientSecret || prev.clientSecret || "",
      clientVersion: clientVersion || String(prev.clientVersion ?? "1"),
      webhookUsername: webhookUsername || prev.webhookUsername || "",
      webhookPassword: webhookPassword || prev.webhookPassword || "",
    };
  } else if (provider === "CASHFREE") {
    const appId = String(formData.get("appId") ?? "").trim();
    const secretKey = String(formData.get("secretKey") ?? "").trim();
    const webhookSecret = String(formData.get("webhookSecret") ?? "").trim();
    if (!existing && (!appId || !secretKey)) {
      return { error: "Cashfree App ID and Secret Key are required.", success: null };
    }
    const prev = existing?.credentialsEnc
      ? (await getDecryptedPaymentIntegration(storeId, "CASHFREE"))?.credentials ?? {}
      : {};
    credentials = {
      appId: appId || prev.appId || "",
      secretKey: secretKey || prev.secretKey || "",
      webhookSecret: webhookSecret || prev.webhookSecret || "",
    };
  }

  let credentialsEnc = "";
  let webhookSecretEnc: string | null = existing?.webhookSecretEnc ?? null;
  try {
    credentialsEnc = encryptIntegrationCredentials(storeId, provider, credentials);
    const rawWhSecret = typeof credentials.webhookSecret === "string" ? credentials.webhookSecret : "";
    if (rawWhSecret) {
      webhookSecretEnc = encryptWebhookSecret(storeId, provider, rawWhSecret);
    }
  } catch (err) {
    return {
      error: err instanceof Error ? err.message : "Failed to encrypt credentials.",
      success: null,
    };
  }

  const credentialMask = computeCredentialMask(provider, credentials);

  await prisma.merchantIntegration.upsert({
    where: { storeId_provider: { storeId, provider } },
    create: {
      storeId,
      provider,
      category: "PAYMENT",
      isEnabled,
      isTestMode,
      credentialsEnc,
      credentialMask,
      webhookSecretEnc,
    },
    update: {
      isEnabled,
      isTestMode,
      credentialsEnc,
      credentialMask,
      webhookSecretEnc,
    },
  });

  await logActivity({
    storeId,
    actorUserId: actorId,
    action: "INTEGRATION_SAVED",
    entityType: "MerchantIntegration",
    metadata: { provider, isEnabled, isTestMode },
  });

  revalidatePath(`/dashboard/stores/${storeId}/integrations`);
  return { error: null, success: `${provider} integration saved (keys encrypted with AES-256-GCM).` };
}

export async function testPaymentIntegrationAction(
  storeId: string,
  providerRaw: string
): Promise<{ ok: boolean; message: string }> {
  try {
    await requireStorePermission(storeId, "INTEGRATIONS_WRITE");
  } catch (err) {
    if (err instanceof ForbiddenError) return { ok: false, message: err.message };
    throw err;
  }

  const provider = providerRaw.toUpperCase() as PaymentProviderKey;
  if (provider === "COD") {
    return { ok: true, message: "COD does not require an external API connection." };
  }

  const integ = await getDecryptedPaymentIntegration(storeId, provider);
  if (!integ) {
    return { ok: false, message: `Save your ${provider} credentials first.` };
  }

  const adapter = buildPaymentAdapter(provider, integ.credentials, integ.row.isTestMode);
  const result = await adapter.testConnection();

  await prisma.merchantIntegration.update({
    where: { id: integ.row.id },
    data: {
      lastTestedAt: new Date(),
      lastTestStatus: result.ok ? "OK" : "ERROR",
      lastTestError: result.ok ? null : result.message,
      consecutiveFailures: result.ok ? 0 : { increment: 1 },
    },
  });

  revalidatePath(`/dashboard/stores/${storeId}/integrations`);
  return result;
}

export async function processOrderRefundAction(
  storeId: string,
  orderId: string,
  amountInPaise: number,
  reason = "Merchant refund"
): Promise<{ ok: boolean; error?: string; refundId?: string }> {
  let actorId: string;
  try {
    const ctx = await requireStorePermission(storeId, "ORDERS_CANCEL_REFUND");
    actorId = ctx.user.id;
  } catch (err) {
    if (err instanceof ForbiddenError) return { ok: false, error: err.message };
    throw err;
  }

  const safeAmount = Math.round(amountInPaise);
  if (!Number.isInteger(safeAmount) || safeAmount <= 0) {
    return { ok: false, error: "Refund amount must be greater than ₹0." };
  }

  const idempotencyKey = `rfnd_${orderId}_${randomBytes(6).toString("hex")}`;

  // Atomic over-refund guard: lock Payment row before checking SUM(refunds)
  let lockedPayment: {
    id: string;
    provider: string;
    providerPaymentId: string | null;
    phonepeTransactionId: string | null;
    refundId: string;
  };

  try {
    lockedPayment = await prisma.$transaction(async (tx) => {
      const payment = await tx.payment.findFirst({
        where: { orderId, order: { storeId }, status: "SUCCESS" },
        orderBy: { createdAt: "desc" },
      });
      if (!payment) {
        throw new Error("No captured payment found for this order.");
      }

      await tx.$queryRaw`SELECT id FROM "Payment" WHERE id = ${payment.id} FOR UPDATE`;

      const existingAgg = await tx.refund.aggregate({
        _sum: { amountInPaise: true },
        where: { paymentId: payment.id, status: { in: ["PENDING", "PROCESSED"] } },
      });
      const alreadyRefunded = existingAgg._sum.amountInPaise ?? 0;
      if (alreadyRefunded + safeAmount > payment.amountInPaise) {
        throw new Error(
          `Refund exceeds remaining refundable balance (₹${((payment.amountInPaise - alreadyRefunded) / 100).toFixed(2)}).`
        );
      }

      const provider = (payment.provider || "MOCK").toUpperCase();
      const refund = await tx.refund.create({
        data: {
          storeId,
          orderId,
          paymentId: payment.id,
          amountInPaise: safeAmount,
          reason,
          status: provider === "COD" ? "PROCESSED" : "PENDING",
          provider,
          idempotencyKey,
          createdByUserId: actorId,
        },
      });

      return {
        id: payment.id,
        provider,
        providerPaymentId: payment.providerPaymentId,
        phonepeTransactionId: payment.phonepeTransactionId,
        refundId: refund.id,
      };
    }, { maxWait: 15_000, timeout: 30_000 });
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Unable to initiate refund." };
  }

  if (lockedPayment.provider !== "COD") {
    try {
      const integ = await getDecryptedPaymentIntegration(storeId, lockedPayment.provider as PaymentProviderKey);
      if (!integ) {
        await prisma.refund.update({
          where: { id: lockedPayment.refundId },
          data: { status: "FAILED" },
        });
        return { ok: false, error: `Payment integration (${lockedPayment.provider}) is not configured; refund failed.` };
      }

      const adapterProvider = lockedPayment.provider as PaymentProviderKey;
      if (adapterProvider === "MOCK" && process.env.NODE_ENV === "production") {
        await prisma.refund.update({
          where: { id: lockedPayment.refundId },
          data: { status: "FAILED" },
        });
        return { ok: false, error: "Mock gateway cannot process refunds in production." };
      }

      const adapter = buildPaymentAdapter(
        adapterProvider,
        integ.credentials,
        integ.row.isTestMode ?? true
      );
      const gwResult = await adapter.refund({
        providerPaymentId:
          lockedPayment.providerPaymentId ?? lockedPayment.phonepeTransactionId ?? lockedPayment.id,
        amountInPaise: safeAmount,
        idempotencyKey,
        reason,
      });
      await prisma.refund.update({
        where: { id: lockedPayment.refundId },
        data: {
          status: gwResult.status,
          providerRefundId: gwResult.providerRefundId,
          rawResponse: gwResult.raw as object | undefined,
        },
      });
    } catch (err) {
      await prisma.refund.update({
        where: { id: lockedPayment.refundId },
        data: { status: "FAILED", rawResponse: { error: err instanceof Error ? err.message : "Refund failed" } },
      });
      return { ok: false, error: err instanceof Error ? err.message : "Gateway refund call failed." };
    }
  }

  await logActivity({
    storeId,
    actorUserId: actorId,
    action: "ORDER_REFUNDED",
    entityType: "Order",
    entityId: orderId,
    metadata: { refundId: lockedPayment.refundId, amountInPaise: safeAmount, reason },
  });

  revalidatePath(`/dashboard/stores/${storeId}/orders`);
  revalidatePath(`/dashboard/stores/${storeId}/orders/${orderId}`);
  return { ok: true, refundId: lockedPayment.refundId };
}
