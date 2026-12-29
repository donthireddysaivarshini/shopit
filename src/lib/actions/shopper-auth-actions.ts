"use server";

import bcrypt from "bcryptjs";
import { redirect } from "next/navigation";
import { z } from "zod";
import type { Customer, OtpPurpose } from "@/generated/prisma/client";
import { mergeGuestCartIntoCustomer } from "@/lib/cart";
import { allowAttempt, TOO_MANY } from "@/lib/client-limit";
import { claimOrdersTx, fullName, normalizeCustomerEmail } from "@/lib/customers/identity";
import { safeReturnTo } from "@/lib/customers/return-to";
import { prisma } from "@/lib/db";
import { clearFlowCookie, readFlowCookie, setFlowCookie } from "@/lib/flow-cookies";
import { deliverSoon, queueEmail } from "@/lib/notifications/outbox";
import { issueOtpChallenge, verifyOtpChallenge } from "@/lib/otp";
import { getActionStore, STORE_UNAVAILABLE } from "@/lib/request-store";
import { clearShopperSessionCookie, getAuthenticatedShopper, setShopperSessionCookie } from "@/lib/shopper-auth";
import { getCanonicalOrigin } from "@/lib/storefront-seo";
import { storefrontPath } from "@/lib/storefront-url";
import { mergeGuestWishlistIntoCustomer } from "@/lib/wishlist";

/**
 * Shopper accounts (AUTHENTICATION §4.1). Three rules hold everywhere: the store comes from the host;
 * an answer never says whether an email is known; an account opens only after its email was confirmed.
 */
export type ShopperAuthState = { error: string | null };

const FLOW = "shopper_flow";
const FLOW_SECONDS = 30 * 60;
type Flow = {
  storeId: string; email: string; purpose: "SHOPPER_EMAIL_VERIFY" | "SHOPPER_EMAIL_LOGIN" | "SHOPPER_PASSWORD_RESET"; returnTo: string;
  /** Only for a registration. The password stays in this browser until the email is confirmed. */
  register?: { firstName: string; lastName: string | null; passwordHash: string; acceptsMarketing: boolean };
  devCode?: string;
};

const WRONG_LOGIN = "Email or password is not correct.";
const LOCK_AFTER = 5;
const LOCK_MS = 15 * 60_000;
/** Compared when the email is unknown, so the answer takes the same time. */
const NO_PASSWORD = bcrypt.hashSync("no-such-password", 10);

const password = z.string().min(8, "Use at least 8 characters.").max(72, "Use at most 72 characters.");
const emailField = z.string().transform((raw, ctx) => {
  const email = normalizeCustomerEmail(raw);
  if (email) return email;
  ctx.addIssue({ code: "custom", message: "Enter a valid email address." });
  return z.NEVER;
});

async function currentStore(param: string) {
  const target = await getActionStore(param);
  return target && !target.isPreview ? target.store : null;
}
type Store = NonNullable<Awaited<ReturnType<typeof currentStore>>>;

const mayAsk = (store: Store, email: string) =>
  Promise.all([
    allowAttempt(`shopper-code:${store.id}`, { limit: 10, windowSeconds: 3600 }, { key: `${store.id}:${email}`, limit: 5, windowSeconds: 3600 }),
    allowAttempt("shopper-code-store", null, { key: store.id, limit: 500, windowSeconds: 86_400 }),
  ]).then((results) => results.every(Boolean));

/** Sends a code and remembers in this browser what it is for. */
async function startFlow(store: Store, flow: Omit<Flow, "storeId" | "devCode">, send: boolean): Promise<void> {
  const issued = send ? await issueOtpChallenge({ target: flow.email, purpose: flow.purpose, storeId: store.id, storeName: store.name }) : null;
  // A failed delivery is not shown: it would tell apart known and unknown addresses. "Send again" helps.
  await setFlowCookie<Flow>(FLOW, { ...flow, storeId: store.id, devCode: issued?.ok ? issued.devCode : undefined }, FLOW_SECONDS);
}

async function openSession(store: Store, customer: Customer): Promise<void> {
  await prisma.customer.update({ where: { id: customer.id }, data: { lastLoginAt: new Date(), failedLoginAttempts: 0, lockedUntil: null } });
  await setShopperSessionCookie(customer);
  await Promise.all([mergeGuestCartIntoCustomer(store.id, customer.id), mergeGuestWishlistIntoCustomer(store.id, customer.id)]);
}

/** Opens the account of a confirmed email: finds or creates it and gives it the earlier guest orders. */
async function openConfirmedAccount(store: Store, email: string, register?: Flow["register"]): Promise<Customer | null> {
  return prisma.$transaction(async (tx) => {
    const existing = await tx.customer.findUnique({ where: { storeId_emailNormalized: { storeId: store.id, emailNormalized: email } } });
    if (existing?.status === "BLOCKED" || existing?.deletedAt) return null;
    const names = register ? { firstName: register.firstName, lastName: register.lastName, name: fullName(register.firstName, register.lastName) } : {};
    const consent = register?.acceptsMarketing ? { acceptsMarketing: true, marketingConsentAt: new Date() } : {};
    const opened = { hasAccount: true, emailVerifiedAt: existing?.emailVerifiedAt ?? new Date() };
    const customer = existing
      ? await tx.customer.update({
          where: { id: existing.id },
          // An account that is open already keeps its password; a registration cannot replace it.
          data: { ...opened, ...(existing.hasAccount ? {} : { ...names, ...consent, passwordHash: register?.passwordHash ?? null }) },
        })
      : await tx.customer.create({ data: { ...opened, ...names, ...consent, storeId: store.id, email, emailNormalized: email, passwordHash: register?.passwordHash ?? null } });
    await claimOrdersTx(tx, { id: customer.id, storeId: store.id, emailNormalized: email });
    return customer;
  });
}

const registerSchema = z.object({
  email: emailField,
  password,
  firstName: z.string().trim().min(1, "Enter your first name.").max(60, "Use at most 60 characters."),
  lastName: z.string().trim().max(60, "Use at most 60 characters.").default("").transform((v) => v || null),
  acceptsMarketing: z.string().optional().transform((v) => v === "on"),
  returnTo: z.string().default(""),
});

export async function registerShopperAction(param: string, _prev: ShopperAuthState, formData: FormData): Promise<ShopperAuthState> {
  void _prev;
  const store = await currentStore(param);
  if (!store) return { error: STORE_UNAVAILABLE };
  const parsed = registerSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  const { email, password: secret, returnTo, ...person } = parsed.data;
  if (!(await mayAsk(store, email))) return { error: TOO_MANY };

  const [passwordHash, existing] = await Promise.all([
    bcrypt.hash(secret, 10),
    prisma.customer.findUnique({ where: { storeId_emailNormalized: { storeId: store.id, emailNormalized: email } }, select: { hasAccount: true } }),
  ]);
  const known = existing?.hasAccount === true;
  if (known) {
    // The page looks the same; only the owner of the mailbox learns about the account.
    const origin = await getCanonicalOrigin(store);
    const logId = await queueEmail(prisma, {
      type: "SHOPPER_HAS_ACCOUNT", vars: { storeName: store.name, loginUrl: `${origin}/account/login`, resetUrl: `${origin}/account/forgot-password` },
      to: email, storeId: store.id, dedupeKey: `shopper-has-account:${store.id}:${email}:${Math.floor(Date.now() / 3_600_000)}`,
    });
    await deliverSoon(logId);
  }
  await startFlow(store, { email, purpose: "SHOPPER_EMAIL_VERIFY", returnTo: safeReturnTo(returnTo), register: { ...person, passwordHash } }, !known);
  redirect(storefrontPath(param, "/account/verify"));
}

export async function requestShopperEmailCodeAction(param: string, _prev: ShopperAuthState, formData: FormData): Promise<ShopperAuthState> {
  void _prev;
  const store = await currentStore(param);
  if (!store) return { error: STORE_UNAVAILABLE };
  const email = emailField.safeParse(String(formData.get("email") ?? ""));
  if (!email.success) return { error: email.error.issues[0].message };
  if (!(await mayAsk(store, email.data))) return { error: TOO_MANY };
  // Also for an unknown email: confirming the code then opens an account (AU-09).
  await startFlow(store, { email: email.data, purpose: "SHOPPER_EMAIL_LOGIN", returnTo: safeReturnTo(String(formData.get("returnTo") ?? "")) }, true);
  redirect(storefrontPath(param, "/account/verify"));
}

export async function requestShopperPasswordResetAction(param: string, _prev: ShopperAuthState, formData: FormData): Promise<ShopperAuthState> {
  void _prev;
  const store = await currentStore(param);
  if (!store) return { error: STORE_UNAVAILABLE };
  const email = emailField.safeParse(String(formData.get("email") ?? ""));
  if (!email.success) return { error: email.error.issues[0].message };
  if (!(await mayAsk(store, email.data))) return { error: TOO_MANY };
  const known = await prisma.customer.count({ where: { storeId: store.id, emailNormalized: email.data, hasAccount: true, status: "ACTIVE", deletedAt: null } });
  await startFlow(store, { email: email.data, purpose: "SHOPPER_PASSWORD_RESET", returnTo: "/account" }, known > 0);
  redirect(storefrontPath(param, "/account/reset-password"));
}

/** What the page with the code field shows. Null when this browser has not asked for a code. */
export async function getShopperFlowAction(param: string): Promise<{ email: string; purpose: Flow["purpose"]; devCode?: string } | null> {
  const [store, flow] = await Promise.all([currentStore(param), readFlowCookie<Flow>(FLOW)]);
  return store && flow?.storeId === store.id ? { email: flow.email, purpose: flow.purpose, devCode: flow.devCode } : null;
}

export async function resendShopperCodeAction(param: string): Promise<ShopperAuthState> {
  const [store, flow] = await Promise.all([currentStore(param), readFlowCookie<Flow>(FLOW)]);
  if (!store || flow?.storeId !== store.id) return { error: "Start again: this page is too old." };
  if (!(await mayAsk(store, flow.email))) return { error: TOO_MANY };
  const customer = await prisma.customer.findUnique({ where: { storeId_emailNormalized: { storeId: store.id, emailNormalized: flow.email } }, select: { hasAccount: true } });
  const send = flow.purpose === "SHOPPER_EMAIL_LOGIN" || (flow.purpose === "SHOPPER_EMAIL_VERIFY") !== (customer?.hasAccount === true);
  await startFlow(store, { email: flow.email, purpose: flow.purpose, returnTo: flow.returnTo, register: flow.register }, send);
  return { error: null };
}

const WRONG_CODE = "This code is not correct or no longer works. Check it, or ask for a new one.";

async function checkCode(store: Store, email: string, purpose: OtpPurpose, code: unknown): Promise<string | null> {
  if (!(await allowAttempt(`shopper-code-check:${store.id}`, { limit: 20, windowSeconds: 600 }))) return TOO_MANY;
  // One text for every reason: "no code was sent" would mean "this email has no account".
  return (await verifyOtpChallenge({ target: email, purpose, code: String(code ?? ""), storeId: store.id })).ok ? null : WRONG_CODE;
}

/** Finishes a registration or a sign-in with an emailed code. */
export async function confirmShopperCodeAction(param: string, _prev: ShopperAuthState, formData: FormData): Promise<ShopperAuthState> {
  void _prev;
  const store = await currentStore(param);
  if (!store) return { error: STORE_UNAVAILABLE };
  const flow = await readFlowCookie<Flow>(FLOW);
  if (!flow || flow.storeId !== store.id || flow.purpose === "SHOPPER_PASSWORD_RESET") return { error: "Start again: this page is too old." };
  const wrong = await checkCode(store, flow.email, flow.purpose, formData.get("code"));
  if (wrong) return { error: wrong };

  const customer = await openConfirmedAccount(store, flow.email, flow.register);
  await clearFlowCookie(FLOW);
  if (!customer) return { error: "This account cannot be used. Please contact the store." };
  await openSession(store, customer);
  redirect(storefrontPath(param, flow.returnTo));
}

export async function loginShopperAction(param: string, _prev: ShopperAuthState, formData: FormData): Promise<ShopperAuthState> {
  void _prev;
  const store = await currentStore(param);
  if (!store) return { error: STORE_UNAVAILABLE };
  const email = normalizeCustomerEmail(String(formData.get("email") ?? ""));
  const secret = String(formData.get("password") ?? "");
  if (!email || !secret) return { error: "Enter your email and password." };
  if (!(await allowAttempt(`shopper-login:${store.id}`, { limit: 20, windowSeconds: 600 }))) return { error: TOO_MANY };

  const customer = await prisma.customer.findUnique({ where: { storeId_emailNormalized: { storeId: store.id, emailNormalized: email } } });
  const usable = customer?.hasAccount && customer.passwordHash && customer.status === "ACTIVE" && !customer.deletedAt ? customer : null;
  const matches = await bcrypt.compare(secret.slice(0, 72), usable?.passwordHash ?? NO_PASSWORD);
  const now = new Date();
  if (!usable || (usable.lockedUntil && usable.lockedUntil > now)) return { error: WRONG_LOGIN };
  if (!matches) {
    const { failedLoginAttempts } = await prisma.customer.update({ where: { id: usable.id }, data: { failedLoginAttempts: { increment: 1 } }, select: { failedLoginAttempts: true } });
    if (failedLoginAttempts >= LOCK_AFTER) {
      await prisma.customer.update({ where: { id: usable.id }, data: { failedLoginAttempts: 0, lockedUntil: new Date(now.getTime() + LOCK_MS) } });
      const logId = await queueEmail(prisma, {
        type: "SHOPPER_LOCKED", vars: { storeName: store.name, resetUrl: `${await getCanonicalOrigin(store)}/account/forgot-password` },
        to: email, storeId: store.id, dedupeKey: `shopper-locked:${usable.id}:${now.getTime()}`,
      });
      await deliverSoon(logId);
    }
    return { error: WRONG_LOGIN };
  }
  await openSession(store, usable);
  redirect(storefrontPath(param, safeReturnTo(String(formData.get("returnTo") ?? ""))));
}

async function tellPasswordChanged(store: Store, customer: { id: string; email: string | null }): Promise<void> {
  if (!customer.email) return;
  const logId = await queueEmail(prisma, {
    type: "SHOPPER_PASSWORD_CHANGED", vars: { storeName: store.name, resetUrl: `${await getCanonicalOrigin(store)}/account/forgot-password` },
    to: customer.email, storeId: store.id, dedupeKey: `shopper-password:${customer.id}:${Date.now()}`,
  });
  await deliverSoon(logId);
}

export async function resetShopperPasswordAction(param: string, _prev: ShopperAuthState, formData: FormData): Promise<ShopperAuthState> {
  void _prev;
  const store = await currentStore(param);
  if (!store) return { error: STORE_UNAVAILABLE };
  const flow = await readFlowCookie<Flow>(FLOW);
  if (!flow || flow.storeId !== store.id || flow.purpose !== "SHOPPER_PASSWORD_RESET") return { error: "Start again: this page is too old." };
  // Before the code, so that a short password does not use it up.
  const next = password.safeParse(String(formData.get("password") ?? ""));
  if (!next.success) return { error: next.error.issues[0].message };
  const wrong = await checkCode(store, flow.email, "SHOPPER_PASSWORD_RESET", formData.get("code"));
  if (wrong) return { error: wrong };

  const passwordHash = await bcrypt.hash(next.data, 10);
  const { count } = await prisma.customer.updateMany({
    where: { storeId: store.id, emailNormalized: flow.email, hasAccount: true, status: "ACTIVE", deletedAt: null },
    data: { passwordHash, sessionVersion: { increment: 1 }, failedLoginAttempts: 0, lockedUntil: null },
  });
  await clearFlowCookie(FLOW);
  if (count === 0) return { error: WRONG_CODE };
  const customer = await prisma.customer.findUniqueOrThrow({ where: { storeId_emailNormalized: { storeId: store.id, emailNormalized: flow.email } } });
  await tellPasswordChanged(store, customer);
  await openSession(store, customer);
  redirect(storefrontPath(param, "/account"));
}

export async function changeShopperPasswordAction(param: string, _prev: ShopperAuthState & { success?: string }, formData: FormData): Promise<ShopperAuthState & { success?: string }> {
  void _prev;
  const store = await currentStore(param);
  const shopper = store && (await getAuthenticatedShopper(store.id));
  if (!store || !shopper) return { error: "Please sign in again." };
  const next = password.safeParse(String(formData.get("newPassword") ?? ""));
  if (!next.success) return { error: next.error.issues[0].message };
  if (!(await allowAttempt("shopper-password", null, { key: shopper.id, limit: 5, windowSeconds: 900 }))) return { error: TOO_MANY };
  if (shopper.passwordHash && !(await bcrypt.compare(String(formData.get("currentPassword") ?? "").slice(0, 72), shopper.passwordHash))) return { error: "The current password is not correct." };

  const saved = await prisma.customer.update({ where: { id: shopper.id }, data: { passwordHash: await bcrypt.hash(next.data, 10), sessionVersion: { increment: 1 } } });
  await setShopperSessionCookie(saved);
  await tellPasswordChanged(store, saved);
  return { error: null, success: "Password saved. Your other devices were signed out." };
}

export async function logoutShopperAction(param: string): Promise<void> {
  const store = await currentStore(param);
  if (store) await clearShopperSessionCookie(store.id);
  redirect(storefrontPath(param));
}

export async function logoutShopperEverywhereAction(param: string): Promise<void> {
  const store = await currentStore(param);
  const shopper = store && (await getAuthenticatedShopper(store.id));
  if (store && shopper) {
    await prisma.customer.update({ where: { id: shopper.id }, data: { sessionVersion: { increment: 1 } } });
    await clearShopperSessionCookie(store.id);
  }
  redirect(storefrontPath(param));
}

export async function requestAccountDeletionAction(param: string): Promise<ShopperAuthState & { devCode?: string }> {
  const store = await currentStore(param);
  const shopper = store && (await getAuthenticatedShopper(store.id));
  if (!store || !shopper?.emailNormalized) return { error: "Please sign in again." };
  if (!(await mayAsk(store, shopper.emailNormalized))) return { error: TOO_MANY };
  const issued = await issueOtpChallenge({ target: shopper.emailNormalized, purpose: "SHOPPER_ACCOUNT_DELETE", storeId: store.id, storeName: store.name });
  return issued.ok ? { error: null, devCode: issued.devCode } : { error: issued.error };
}

/** Removes the person; orders and invoices stay, because tax law asks for them (AUTHENTICATION §4.5). */
export async function deleteShopperAccountAction(param: string, _prev: ShopperAuthState, formData: FormData): Promise<ShopperAuthState> {
  void _prev;
  const store = await currentStore(param);
  const shopper = store && (await getAuthenticatedShopper(store.id));
  if (!store || !shopper?.emailNormalized) return { error: "Please sign in again." };
  const wrong = await checkCode(store, shopper.emailNormalized, "SHOPPER_ACCOUNT_DELETE", formData.get("code"));
  if (wrong) return { error: wrong };
  await prisma.$transaction([
    prisma.customerAddress.deleteMany({ where: { customerId: shopper.id } }),
    prisma.wishlistItem.deleteMany({ where: { customerId: shopper.id } }),
    prisma.cart.deleteMany({ where: { customerId: shopper.id } }),
    prisma.customerIdentity.deleteMany({ where: { customerId: shopper.id } }),
    prisma.newsletterSubscriber.deleteMany({ where: { storeId: store.id, email: shopper.emailNormalized } }),
    prisma.customer.update({
      where: { id: shopper.id },
      data: {
        name: "Deleted customer", firstName: null, lastName: null, email: null, emailNormalized: null, emailVerifiedAt: null, phone: null, phoneVerifiedAt: null, passwordHash: null,
        hasAccount: false, acceptsMarketing: false, notes: null, tags: [], sessionVersion: { increment: 1 }, deletedAt: new Date(),
      },
    }),
  ]);
  await clearShopperSessionCookie(store.id);
  redirect(storefrontPath(param));
}
