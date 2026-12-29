"use server";

import { createHash, randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";
import { AuthError } from "next-auth";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { signIn, signOut } from "@/lib/auth";
import { bumpUserSessionVersionCache, requireUser } from "@/lib/dal";
import { normalizeIndianPhone } from "@/lib/gstin";
import { issueOtpChallenge, verifyOtpChallenge } from "@/lib/otp";
import { allowAttempt, TOO_MANY } from "@/lib/client-limit";
import {
  clearFlowCookie,
  createSessionTicket,
  GOOGLE_LINK_COOKIE,
  readFlowCookie,
  setFlowCookie,
  SIGNUP_COOKIE,
  type GoogleLinkFlow,
  type SignupFlow,
} from "@/lib/flow-cookies";
import { getAppOrigin } from "@/lib/storefront-url";
import { sanitizeCallbackUrl } from "@/lib/auth-guards";
import { deliverSoon, queueEmail } from "@/lib/notifications/outbox";

export type FormState = { error: string | null };

export type AccountFormState = { error: string | null };

export type EmailChangeState = { error: string | null; sentTo: string | null; devCode?: string };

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

const MINUTE = 60;
const HOUR = 60 * MINUTE;
const TERMS_VERSION = "2026-12";
const WRONG_LOGIN = "Email or password is incorrect.";
const WRONG_CODE = "That code is not right or has expired. You can ask for a new one.";

const emailSchema = z.string().trim().toLowerCase().email("Enter a valid email address.").max(254);
const passwordSchema = z
  .string()
  .min(8, "Use at least 8 characters for the password.")
  .max(200, "Use at most 200 characters for the password.");

const hourBucket = () => Math.floor(Date.now() / 3_600_000);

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

  if (
    !(await allowAttempt("login", { limit: 20, windowSeconds: 10 * MINUTE }, { key: email, limit: 15, windowSeconds: 15 * MINUTE }))
  ) {
    return { error: TOO_MANY };
  }

  try {
    await signIn("credentials", { email, password, redirectTo: loginTarget(formData) });
  } catch (error) {
    // One answer for unknown address, wrong password and locked account (AC-AUTH-02).
    if (error instanceof AuthError) return { error: WRONG_LOGIN };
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

/** Sends the code to a new account, or a note to the owner of an existing one. Same answer for both. */
async function sendSignupMessage(email: string): Promise<{ devCode?: string }> {
  const user = await prisma.user.findUnique({ where: { email }, select: { id: true, emailVerified: true } });
  if (!user?.emailVerified) {
    const issued = await issueOtpChallenge({ target: email, purpose: "MERCHANT_VERIFY" });
    return issued.ok ? { devCode: issued.devCode } : {};
  }
  const origin = getAppOrigin();
  const logId = await queueEmail(prisma, {
    type: "ACCOUNT_EXISTS",
    vars: { loginUrl: `${origin}/login`, resetUrl: `${origin}/forgot-password` },
    to: email,
    dedupeKey: `exists:${user.id}:${hourBucket()}`,
  });
  await deliverSoon(logId);
  return {};
}

const signupSchema = z.object({
  name: z.string().trim().min(1, "Enter your name.").max(120),
  email: emailSchema,
  password: passwordSchema,
  terms: z.literal("on", { message: "Please accept the terms to create an account." }),
});

/** Where a new merchant goes: back to an invite, else to a new store with the chosen template. */
function signupTarget(formData: FormData): string {
  const next = sanitizeCallbackUrl(String(formData.get("callbackUrl") ?? ""));
  if (next !== "/dashboard") return next;
  const template = String(formData.get("template") ?? "");
  return /^[a-z0-9-]{1,40}$/.test(template) ? `/dashboard/stores/new?template=${template}` : next;
}

export async function signupAction(
  _prevState: FormState,
  formData: FormData
): Promise<FormState> {
  void _prevState;
  const parsed = signupSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Please check your details." };
  }
  const { name, email, password } = parsed.data;

  if (!(await allowAttempt("signup", { limit: 5, windowSeconds: HOUR }, { key: email, limit: 3, windowSeconds: HOUR }))) {
    return { error: TOO_MANY };
  }

  // Always hashed, so an existing address does not answer faster than a new one.
  const passwordHash = await bcrypt.hash(password, 10);
  const { devCode } = await sendSignupMessage(email);

  await setFlowCookie<SignupFlow>(SIGNUP_COOKIE, { email, name, passwordHash, next: signupTarget(formData), devCode }, HOUR);
  redirect("/signup/verify");
}

export async function verifySignupAction(_prevState: FormState, formData: FormData): Promise<FormState> {
  void _prevState;
  const flow = await readFlowCookie<SignupFlow>(SIGNUP_COOKIE);
  if (!flow) return { error: "This page has expired. Please sign up or log in again." };
  if (!(await allowAttempt("code-check", { limit: 20, windowSeconds: 10 * MINUTE }))) return { error: TOO_MANY };

  const code = String(formData.get("code") ?? "").trim();
  // The same answer when no code was ever sent, because the address already has an account.
  const verified = await verifyOtpChallenge({ target: flow.email, purpose: "MERCHANT_VERIFY", code });
  if (!verified.ok) return { error: WRONG_CODE };

  const account = {
    name: flow.name,
    passwordHash: flow.passwordHash,
    emailVerified: new Date(),
    termsAcceptedAt: new Date(),
    termsVersion: TERMS_VERSION,
  };
  const user = await prisma.user.upsert({
    where: { email: flow.email },
    create: { email: flow.email, ...account },
    // An older account whose address was never confirmed now belongs to the owner of the mailbox.
    update: { ...account, sessionVersion: { increment: 1 } },
    select: { id: true, sessionVersion: true },
  });
  await bumpUserSessionVersionCache(user.id, user.sessionVersion);
  await clearFlowCookie(SIGNUP_COOKIE);
  await signIn("session-ticket", { ticket: createSessionTicket(user.id), redirect: false });
  redirect(flow.next);
}

export async function resendSignupCodeAction(): Promise<void> {
  const flow = await readFlowCookie<SignupFlow>(SIGNUP_COOKIE);
  if (!flow) redirect("/signup");
  const allowed = await allowAttempt(
    "email-code",
    { limit: 10, windowSeconds: HOUR },
    { key: flow.email, limit: 5, windowSeconds: HOUR }
  );
  if (allowed) {
    const { devCode } = await sendSignupMessage(flow.email);
    await setFlowCookie<SignupFlow>(SIGNUP_COOKIE, { ...flow, devCode }, HOUR);
  }
  redirect("/signup/verify?sent=1");
}

/** AU-04: an existing account is opened by Google only after its password was entered once. */
export async function linkGoogleAction(_prevState: FormState, formData: FormData): Promise<FormState> {
  void _prevState;
  const flow = await readFlowCookie<GoogleLinkFlow>(GOOGLE_LINK_COOKIE);
  if (!flow) return { error: "This page has expired. Please start again with Google." };
  if (
    !(await allowAttempt("login", { limit: 20, windowSeconds: 10 * MINUTE }, { key: flow.email, limit: 15, windowSeconds: 15 * MINUTE }))
  ) {
    return { error: TOO_MANY };
  }

  try {
    await signIn("credentials", { email: flow.email, password: String(formData.get("password") ?? ""), redirect: false });
  } catch (error) {
    if (error instanceof AuthError) return { error: "That password is incorrect." };
    throw error;
  }
  const user = await prisma.user.findUniqueOrThrow({ where: { email: flow.email }, select: { id: true } });
  await prisma.account.createMany({
    data: { userId: user.id, type: "oidc", provider: "google", providerAccountId: flow.providerAccountId },
    skipDuplicates: true,
  });
  // Google confirmed the address, so it counts as verified.
  await prisma.user.updateMany({ where: { id: user.id, emailVerified: null }, data: { emailVerified: new Date() } });
  await clearFlowCookie(GOOGLE_LINK_COOKIE);
  redirect("/dashboard");
}

export async function sendVerificationOtpAction(
  _prevState: OtpSendState,
  formData: FormData
): Promise<OtpSendState> {
  void _prevState;
  const user = await requireUser();
  const channel = String(formData.get("channel") ?? "email");
  if (!(await allowAttempt("email-code", { limit: 10, windowSeconds: HOUR }))) return { error: TOO_MANY, sentTo: null };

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
    // Saved only after the code is confirmed, so nobody can claim someone else's number (A:S5).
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
    const phone = normalizeIndianPhone(String(formData.get("phone") ?? ""));
    if (!phone) return { error: "Enter your mobile number first." };
    const check = await verifyOtpChallenge({
      target: phone,
      purpose: "MERCHANT_VERIFY",
      code,
    });
    if (!check.ok) return { error: check.error };
    const conflict = await prisma.user.findUnique({ where: { phone }, select: { id: true } });
    if (conflict && conflict.id !== user.id) return { error: "This mobile number is already verified on another account." };
    await prisma.user.update({ where: { id: user.id }, data: { phone, phoneVerifiedAt: new Date() } });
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
  const parsedEmail = emailSchema.safeParse(formData.get("email") ?? "");
  if (!parsedEmail.success) {
    return { error: "Enter your email address.", submitted: false };
  }
  const email = parsedEmail.data;

  if (!(await allowAttempt("reset", { limit: 5, windowSeconds: HOUR }, { key: email, limit: 3, windowSeconds: HOUR }))) {
    return { error: TOO_MANY, submitted: false };
  }

  let devResetUrl: string | null = null;
  const user = await prisma.user.findUnique({ where: { email }, select: { id: true } });
  if (user) {
    const rawToken = randomBytes(24).toString("hex");
    const expiresAt = new Date(Date.now() + 30 * 60 * 1000);
    const resetUrl = `${getAppOrigin()}/reset-password?token=${rawToken}`;

    const logId = await prisma.$transaction(async (tx) => {
      // Asking again cancels the links sent before.
      await tx.passwordResetToken.updateMany({ where: { userId: user.id, consumedAt: null }, data: { consumedAt: new Date() } });
      const token = await tx.passwordResetToken.create({
        data: { userId: user.id, tokenHash: hashResetToken(rawToken), expiresAt },
      });
      return queueEmail(tx, {
        type: "PASSWORD_RESET",
        vars: {},
        secrets: { resetUrl },
        to: email,
        dedupeKey: `reset:${token.id}`,
        notAfter: expiresAt,
      });
    });
    await deliverSoon(logId);

    if (process.env.DEV_EXPOSE_TOKENS === "true") devResetUrl = resetUrl;
  }

  return { error: null, submitted: true, devResetUrl };
}

async function notifyPasswordChanged(user: { id: string; email: string; sessionVersion: number }): Promise<void> {
  const logId = await queueEmail(prisma, {
    type: "PASSWORD_CHANGED",
    vars: { resetUrl: `${getAppOrigin()}/forgot-password` },
    to: user.email,
    dedupeKey: `password-changed:${user.id}:${user.sessionVersion}`,
  });
  await deliverSoon(logId);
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
  const checkedPassword = passwordSchema.safeParse(password);
  if (!checkedPassword.success) return { error: checkedPassword.error.issues[0].message };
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

    // Opening the link proves the mailbox as well.
    await tx.user.updateMany({ where: { id: record.userId, emailVerified: null }, data: { emailVerified: new Date() } });
    return tx.user.update({
      where: { id: record.userId },
      data: {
        passwordHash,
        failedLoginAttempts: 0,
        lockedUntil: null,
        sessionVersion: { increment: 1 },
      },
      select: { id: true, email: true, sessionVersion: true },
    });
  });

  if (!updatedUser) {
    return { error: "This reset link has already been used." };
  }

  await bumpUserSessionVersionCache(updatedUser.id, updatedUser.sessionVersion);
  await notifyPasswordChanged(updatedUser);
  redirect("/login?reset=1");
}

/** Confirms the person at the keyboard. Failures count towards the account lock. */
async function confirmPassword(userId: string, password: string): Promise<{ error: string } | { email: string }> {
  if (!(await allowAttempt("password-confirm", null, { key: userId, limit: 5, windowSeconds: 15 * MINUTE }))) {
    return { error: TOO_MANY };
  }
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { email: true, passwordHash: true } });
  if (!user.passwordHash) {
    return { error: "Your account has no password yet. Set one with \"Forgot password\" on the login page first." };
  }
  if (!(await bcrypt.compare(password, user.passwordHash))) return { error: "Current password is incorrect." };
  return { email: user.email };
}

export async function changePasswordAction(
  _prevState: AccountFormState,
  formData: FormData
): Promise<AccountFormState> {
  void _prevState;
  const user = await requireUser();
  const newPassword = String(formData.get("newPassword") ?? "");

  const checked = passwordSchema.safeParse(newPassword);
  if (!checked.success) return { error: checked.error.issues[0].message };
  if (newPassword !== String(formData.get("confirmPassword") ?? "")) {
    return { error: "New passwords do not match." };
  }
  const confirmed = await confirmPassword(user.id!, String(formData.get("currentPassword") ?? ""));
  if ("error" in confirmed) return confirmed;

  const updated = await prisma.user.update({
    where: { id: user.id },
    data: { passwordHash: await bcrypt.hash(newPassword, 10), sessionVersion: { increment: 1 } },
    select: { id: true, email: true, sessionVersion: true },
  });
  await bumpUserSessionVersionCache(updated.id, updated.sessionVersion);
  // All other devices are signed out now; this one gets a fresh session.
  await signIn("credentials", { email: updated.email, password: newPassword, redirect: false });
  await notifyPasswordChanged(updated);
  // A new request is needed: this one still carries the old, now invalid session cookie.
  redirect("/dashboard/account?password-changed=1");
}

/** AU-05, step 1: the new address is only remembered until its code is entered. */
export async function requestEmailChangeAction(_prevState: EmailChangeState, formData: FormData): Promise<EmailChangeState> {
  void _prevState;
  const user = await requireUser();
  const parsed = emailSchema.safeParse(formData.get("newEmail") ?? "");
  if (!parsed.success) return { error: parsed.error.issues[0].message, sentTo: null };
  const newEmail = parsed.data;

  const confirmed = await confirmPassword(user.id!, String(formData.get("currentPassword") ?? ""));
  if ("error" in confirmed) return { error: confirmed.error, sentTo: null };
  if (newEmail === confirmed.email) return { error: "This is already your email address.", sentTo: null };
  if (!(await allowAttempt("email-code", { limit: 10, windowSeconds: HOUR }, { key: newEmail, limit: 5, windowSeconds: HOUR }))) {
    return { error: TOO_MANY, sentTo: null };
  }

  await prisma.user.update({ where: { id: user.id }, data: { pendingEmail: newEmail } });
  // An address that already has an account gets no code; the page does not reveal that.
  const taken = await prisma.user.findUnique({ where: { email: newEmail }, select: { id: true } });
  let devCode: string | undefined;
  if (!taken) {
    const issued = await issueOtpChallenge({ target: newEmail, purpose: "EMAIL_CHANGE" });
    if (!issued.ok) return { error: issued.error, sentTo: null };
    devCode = issued.devCode;
  }
  return { error: null, sentTo: newEmail, devCode };
}

/** AU-05, step 2: the change takes effect, the old address is told, other sessions end. */
export async function confirmEmailChangeAction(_prevState: AccountFormState, formData: FormData): Promise<AccountFormState> {
  void _prevState;
  const user = await requireUser();
  if (!(await allowAttempt("code-check", { limit: 20, windowSeconds: 10 * MINUTE }))) return { error: TOO_MANY };

  const current = await prisma.user.findUniqueOrThrow({ where: { id: user.id }, select: { id: true, email: true, pendingEmail: true } });
  if (!current.pendingEmail) return { error: "Ask for a code first." };
  const newEmail = current.pendingEmail;
  const verified = await verifyOtpChallenge({ target: newEmail, purpose: "EMAIL_CHANGE", code: String(formData.get("code") ?? "") });
  if (!verified.ok) return { error: WRONG_CODE };

  let logId: string | null;
  let updated: { id: string; sessionVersion: number };
  try {
    [updated, logId] = await prisma.$transaction(async (tx) => {
      const row = await tx.user.update({
        where: { id: current.id, email: current.email },
        data: { email: newEmail, emailVerified: new Date(), pendingEmail: null, sessionVersion: { increment: 1 } },
        select: { id: true, sessionVersion: true },
      });
      const id = await queueEmail(tx, {
        type: "EMAIL_CHANGED",
        vars: { newEmail },
        to: current.email,
        dedupeKey: `email-changed:${row.id}:${row.sessionVersion}`,
      });
      return [row, id] as const;
    });
  } catch {
    return { error: WRONG_CODE }; // The address was taken in the meantime.
  }
  await bumpUserSessionVersionCache(updated.id, updated.sessionVersion);
  await deliverSoon(logId);
  await signOut({ redirect: false });
  redirect("/login?email-changed=1");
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
