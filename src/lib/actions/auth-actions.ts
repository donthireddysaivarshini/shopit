"use server";

import { createHash, randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";
import { AuthError } from "next-auth";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { signIn, signOut } from "@/lib/auth";
import { bumpUserSessionVersionCache, requireUser } from "@/lib/dal";
import { normalizeIndianPhone } from "@/lib/gstin";
import { issueOtpChallenge, verifyOtpChallenge } from "@/lib/otp";
import { checkRateLimit } from "@/lib/rate-limit";
import { getOrigin } from "@/lib/request-origin";
import { sanitizeCallbackUrl } from "@/lib/auth-guards";
import { sendPasswordResetEmail } from "@/lib/email/provider";

export type FormState = { error: string | null };

export type OtpSendState = {
  error: string | null;
  sentTo: string | null;
  devCode?: string | null;
};

export type ResetRequestState = {
  error: string | null;
  submitted: boolean;
  devResetUrl?: string | null;
};

function hashResetToken(raw: string): string {
  return createHash("sha256").update(raw).digest("hex");
}

export async function googleLoginAction(formData: FormData): Promise<void> {
  await signIn("google", { redirectTo: loginTarget(formData) });
}

/** Back to the page that asked for the login; outside addresses fall back to the dashboard. */
function loginTarget(formData: FormData): string {
  return sanitizeCallbackUrl(String(formData.get("callbackUrl") ?? ""));
}

export async function loginAction(
  _prevState: FormState,
  formData: FormData
): Promise<FormState> {
  void _prevState;
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const password = String(formData.get("password") ?? "");

  if (!email || !password) {
    return { error: "Email and password are required." };
  }

  const rl = await checkRateLimit({
    key: `auth:login:${email}`,
    limit: 15,
    windowSeconds: 900,
  });
  if (!rl.allowed) {
    const retryAfterSeconds = Math.max(1, Math.ceil((rl.resetAt.getTime() - Date.now()) / 1000));
    return { error: `Too many sign-in attempts. Wait ${retryAfterSeconds}s and try again.` };
  }

  const existing = await prisma.user.findUnique({
    where: { email },
    select: { lockedUntil: true },
  });
  if (existing?.lockedUntil && existing.lockedUntil > new Date()) {
    const minutesLeft = Math.max(1, Math.ceil((existing.lockedUntil.getTime() - Date.now()) / 60_000));
    return {
      error: `Account temporarily locked due to repeated failed attempts. Try again in ${minutesLeft} minute(s) or reset your password.`,
    };
  }

  try {
    await signIn("credentials", { email, password, redirectTo: loginTarget(formData) });
  } catch (error) {
    if (error instanceof AuthError) {
      const updated = await prisma.user.findUnique({
        where: { email },
        select: { lockedUntil: true, failedLoginAttempts: true },
      });
      if (updated?.lockedUntil && updated.lockedUntil > new Date()) {
        return {
          error: "Account temporarily locked for 15 minutes due to 5 failed attempts.",
        };
      }
      return { error: "Invalid email or password." };
    }
    throw error;
  }

  return { error: null };
}

export async function sendMobileLoginOtpAction(
  _prevState: OtpSendState,
  formData: FormData
): Promise<OtpSendState> {
  void _prevState;
  const rawPhone = String(formData.get("phone") ?? "");
  const phone = normalizeIndianPhone(rawPhone);
  if (!phone) {
    return { error: "Enter a valid 10-digit Indian mobile number.", sentTo: null };
  }

  const user = await prisma.user.findUnique({ where: { phone }, select: { id: true, lockedUntil: true } });
  if (!user) {
    return { error: "No merchant account is linked to this mobile number yet.", sentTo: null };
  }
  if (user.lockedUntil && user.lockedUntil > new Date()) {
    return { error: "Account is temporarily locked. Try again later.", sentTo: null };
  }

  const issued = await issueOtpChallenge({ target: phone, purpose: "MERCHANT_LOGIN" });
  if (!issued.ok) {
    return { error: issued.error, sentTo: null };
  }

  return { error: null, sentTo: phone, devCode: issued.devCode ?? null };
}

export async function loginWithOtpAction(
  _prevState: FormState,
  formData: FormData
): Promise<FormState> {
  void _prevState;
  const phone = normalizeIndianPhone(String(formData.get("phone") ?? ""));
  const code = String(formData.get("code") ?? "").trim();

  if (!phone || !/^\d{6}$/.test(code)) {
    return { error: "Enter your mobile number and 6-digit OTP." };
  }

  try {
    await signIn("mobile-otp", { phone, code, redirectTo: loginTarget(formData) });
  } catch (error) {
    if (error instanceof AuthError) {
      return { error: "Invalid or expired verification code." };
    }
    throw error;
  }

  return { error: null };
}

export async function signupAction(
  _prevState: FormState,
  formData: FormData
): Promise<FormState> {
  void _prevState;
  const name = String(formData.get("name") ?? "").trim();
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const rawPhone = String(formData.get("phone") ?? "").trim();
  const password = String(formData.get("password") ?? "");

  if (!name || !email || password.length < 8) {
    return { error: "Please fill in all fields (password must be 8+ characters)." };
  }

  let phone: string | null = null;
  if (rawPhone) {
    phone = normalizeIndianPhone(rawPhone);
    if (!phone) {
      return { error: "Enter a valid 10-digit Indian mobile number (or leave blank)." };
    }
    const phoneInUse = await prisma.user.findUnique({ where: { phone }, select: { id: true } });
    if (phoneInUse) {
      return { error: "This mobile number is already linked to another account." };
    }
  }

  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) {
    return { error: "An account with that email already exists." };
  }

  const passwordHash = await bcrypt.hash(password, 10);
  await prisma.user.create({
    data: { name, email, phone, passwordHash },
  });

  // Trigger initial email verification challenge best-effort
  await issueOtpChallenge({ target: email, purpose: "MERCHANT_VERIFY" }).catch(() => {});

  try {
    await signIn("credentials", { email, password, redirectTo: "/dashboard" });
  } catch (error) {
    if (error instanceof AuthError) {
      return { error: "Account created, but sign-in failed. Please log in." };
    }
    throw error;
  }

  return { error: null };
}

export async function sendVerificationOtpAction(
  _prevState: OtpSendState,
  formData: FormData
): Promise<OtpSendState> {
  void _prevState;
  const user = await requireUser();
  const channel = String(formData.get("channel") ?? "email");

  if (channel === "phone") {
    const rawPhone = String(formData.get("phone") ?? "");
    const phone = normalizeIndianPhone(rawPhone);
    if (!phone) {
      return { error: "Enter a valid 10-digit Indian mobile number.", sentTo: null };
    }
    const conflict = await prisma.user.findUnique({ where: { phone }, select: { id: true } });
    if (conflict && conflict.id !== user.id) {
      return { error: "This mobile number is already verified on another account.", sentTo: null };
    }
    await prisma.user.update({ where: { id: user.id }, data: { phone } });
    const issued = await issueOtpChallenge({ target: phone, purpose: "MERCHANT_VERIFY" });
    if (!issued.ok) return { error: issued.error, sentTo: null };
    return { error: null, sentTo: phone, devCode: issued.devCode ?? null };
  }

  if (!user.email) {
    return { error: "No email address on file.", sentTo: null };
  }
  const issued = await issueOtpChallenge({ target: user.email, purpose: "MERCHANT_VERIFY" });
  if (!issued.ok) return { error: issued.error, sentTo: null };
  return { error: null, sentTo: user.email, devCode: issued.devCode ?? null };
}

export async function confirmVerificationOtpAction(
  _prevState: FormState,
  formData: FormData
): Promise<FormState> {
  void _prevState;
  const user = await requireUser();
  const channel = String(formData.get("channel") ?? "email");
  const code = String(formData.get("code") ?? "").trim();

  if (channel === "phone") {
    const dbUser = await prisma.user.findUnique({ where: { id: user.id }, select: { phone: true } });
    if (!dbUser?.phone) return { error: "Save a mobile number first." };
    const check = await verifyOtpChallenge({
      target: dbUser.phone,
      purpose: "MERCHANT_VERIFY",
      code,
    });
    if (!check.ok) return { error: check.error };
    await prisma.user.update({ where: { id: user.id }, data: { phoneVerifiedAt: new Date() } });
  } else {
    if (!user.email) return { error: "Email not found." };
    const check = await verifyOtpChallenge({
      target: user.email,
      purpose: "MERCHANT_VERIFY",
      code,
    });
    if (!check.ok) return { error: check.error };
    await prisma.user.update({ where: { id: user.id }, data: { emailVerified: new Date() } });
  }

  revalidatePath("/dashboard");
  return { error: null };
}

export async function requestPasswordResetAction(
  _prevState: ResetRequestState,
  formData: FormData
): Promise<ResetRequestState> {
  void _prevState;
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  if (!email) {
    return { error: "Enter your email address.", submitted: false };
  }

  const rl = await checkRateLimit({
    key: `auth:reset:${email}`,
    limit: 3,
    windowSeconds: 900,
  });
  if (!rl.allowed) {
    const retryAfterSeconds = Math.max(1, Math.ceil((rl.resetAt.getTime() - Date.now()) / 1000));
    return {
      error: `Please wait ${retryAfterSeconds}s before requesting another reset link.`,
      submitted: false,
    };
  }

  let devResetUrl: string | null = null;
  const user = await prisma.user.findUnique({ where: { email }, select: { id: true } });
  if (user) {
    const rawToken = randomBytes(24).toString("hex");
    const tokenHash = hashResetToken(rawToken);
    const expiresAt = new Date(Date.now() + 30 * 60 * 1000);

    await prisma.passwordResetToken.create({
      data: { userId: user.id, tokenHash, expiresAt },
    });

    const origin = await getOrigin();
    const resetUrl = `${origin}/reset-password?token=${rawToken}`;
    await sendPasswordResetEmail({ to: email, resetUrl }).catch(() => {});

    if (process.env.DEV_EXPOSE_TOKENS === "true") {
      devResetUrl = resetUrl;
      console.info(`[PASSWORD_RESET:DEV] email=${email} url=${devResetUrl}`);
    }
  }

  return { error: null, submitted: true, devResetUrl };
}

export async function resetPasswordAction(
  _prevState: FormState,
  formData: FormData
): Promise<FormState> {
  void _prevState;
  const rawToken = String(formData.get("token") ?? "").trim();
  const password = String(formData.get("password") ?? "");
  const confirmPassword = String(formData.get("confirmPassword") ?? "");

  if (!rawToken) return { error: "Missing reset token." };
  if (password.length < 8) return { error: "Password must be at least 8 characters." };
  if (password !== confirmPassword) return { error: "Passwords do not match." };

  const tokenHash = hashResetToken(rawToken);
  const record = await prisma.passwordResetToken.findUnique({ where: { tokenHash } });
  if (!record || record.consumedAt || record.expiresAt < new Date()) {
    return { error: "This password reset link is invalid or has expired." };
  }

  const passwordHash = await bcrypt.hash(password, 10);
  const updatedUser = await prisma.$transaction(async (tx) => {
    const claimed = await tx.passwordResetToken.updateMany({
      where: { id: record.id, consumedAt: null },
      data: { consumedAt: new Date() },
    });
    if (claimed.count === 0) return null;

    return tx.user.update({
      where: { id: record.userId },
      data: {
        passwordHash,
        failedLoginAttempts: 0,
        lockedUntil: null,
        sessionVersion: { increment: 1 },
      },
      select: { id: true, sessionVersion: true },
    });
  });

  if (!updatedUser) {
    return { error: "This reset link has already been used." };
  }

  await bumpUserSessionVersionCache(updatedUser.id, updatedUser.sessionVersion);
  redirect("/login?reset=1");
}

export async function changePasswordAction(
  _prevState: FormState,
  formData: FormData
): Promise<FormState> {
  void _prevState;
  const user = await requireUser();
  const currentPassword = String(formData.get("currentPassword") ?? "");
  const newPassword = String(formData.get("newPassword") ?? "");
  const confirmPassword = String(formData.get("confirmPassword") ?? "");

  if (newPassword.length < 8) {
    return { error: "New password must be at least 8 characters." };
  }
  if (newPassword !== confirmPassword) {
    return { error: "New passwords do not match." };
  }

  const dbUser = await prisma.user.findUnique({
    where: { id: user.id },
    select: { passwordHash: true },
  });
  if (!dbUser?.passwordHash) {
    return { error: "Password login is not configured for this account." };
  }

  const matches = await bcrypt.compare(currentPassword, dbUser.passwordHash);
  if (!matches) {
    return { error: "Current password is incorrect." };
  }

  const passwordHash = await bcrypt.hash(newPassword, 10);
  const updated = await prisma.user.update({
    where: { id: user.id },
    data: { passwordHash, sessionVersion: { increment: 1 } },
    select: { id: true, sessionVersion: true },
  });

  await bumpUserSessionVersionCache(updated.id, updated.sessionVersion);
  return { error: null };
}

export async function signOutEverywhereAction(): Promise<void> {
  const user = await requireUser();
  const updated = await prisma.user.update({
    where: { id: user.id },
    data: { sessionVersion: { increment: 1 } },
    select: { id: true, sessionVersion: true },
  });
  await bumpUserSessionVersionCache(updated.id, updated.sessionVersion);
  await signOut({ redirect: false });
  redirect("/login");
}

export async function logoutAction() {
  await signOut({ redirect: false });
  redirect("/");
}
