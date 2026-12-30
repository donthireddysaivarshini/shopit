import { createHash, randomBytes } from "node:crypto";
import { prisma } from "@/lib/db";
import { deliverSoon, queueEmail } from "@/lib/notifications/outbox";
import { getAppOrigin } from "@/lib/storefront-url";

export function hashResetToken(raw: string): string {
  return createHash("sha256").update(raw).digest("hex");
}

/** Sends a link for a new password that works once, for 30 minutes. Returns it for local development only. */
export async function sendPasswordReset(user: { id: string; email: string }): Promise<string> {
  const rawToken = randomBytes(24).toString("hex");
  const expiresAt = new Date(Date.now() + 30 * 60 * 1000);
  const resetUrl = `${getAppOrigin()}/reset-password?token=${rawToken}`;
  const logId = await prisma.$transaction(async (tx) => {
    // Asking again cancels the links sent before.
    await tx.passwordResetToken.updateMany({ where: { userId: user.id, consumedAt: null }, data: { consumedAt: new Date() } });
    const token = await tx.passwordResetToken.create({ data: { userId: user.id, tokenHash: hashResetToken(rawToken), expiresAt } });
    return queueEmail(tx, { type: "PASSWORD_RESET", vars: {}, secrets: { resetUrl }, to: user.email, dedupeKey: `reset:${token.id}`, notAfter: expiresAt });
  });
  await deliverSoon(logId);
  return resetUrl;
}
