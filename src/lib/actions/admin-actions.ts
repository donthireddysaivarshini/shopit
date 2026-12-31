"use server";

import { randomBytes } from "node:crypto";
import bcrypt from "bcryptjs";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import {
  ADMIN_ROLES, AdminForbiddenError, auditAdmin, clearAdminSessionCookie, endEnrolment, hashRecoveryCode, newRecoveryCodes, readEnrolment, readTotpSecret, requireAdmin, setAdminSessionCookie, startEnrolment,
  totpContext, verifyTotpCode, type AdminRight,
} from "@/lib/admin-auth";
import { logActivity } from "@/lib/audit";
import { BILLING_PROVIDER, workOnBillingEvent } from "@/lib/billing/webhook";
import { BillingError, extendTrial, givePlan } from "@/lib/billing/subscriptions";
import { allowAttempt, TOO_MANY } from "@/lib/client-limit";
import { encryptSecret } from "@/lib/crypto";
import { prisma } from "@/lib/db";
import { DEFAULT_STARTER_ENTITLEMENTS } from "@/lib/entitlements";
import { sendPasswordReset } from "@/lib/password-reset";
import { processWebhookSoon } from "@/lib/payments/webhooks";
import { getQueue, SHOPIT_QUEUES } from "@/lib/queues";
import { getAppOrigin } from "@/lib/storefront-url";
import { createAdminToken } from "@/lib/admin-auth";
import { SUPPORT_VIEW_MINUTES } from "@/lib/support-view";

export type AdminState = { error: string | null; success?: string; /** Shown once after connecting the authenticator app. */ codes?: string[]; /** The browser opens it itself: Next.js would look at a redirect first and use up a key that works once. */ open?: string };
class AdminError extends Error {}

/** One frame for all changes: the right first, then the input, then the work. */
async function change(right: AdminRight, work: (admin: { id: string; email: string }) => Promise<string>): Promise<AdminState> {
  try {
    const success = await work(await requireAdmin(right));
    revalidatePath("/admin", "layout");
    return { error: null, success };
  } catch (err) {
    if (err instanceof AdminError || err instanceof AdminForbiddenError || err instanceof BillingError) return { error: err.message };
    if (err instanceof z.ZodError) return { error: err.issues[0].message };
    throw err;
  }
}
const read = (form: FormData, name: string) => String(form.get(name) ?? "").trim();
const reasonSchema = z.string().trim().min(3, "Write a reason. It is kept in the record.").max(300, "Use at most 300 characters.");
const day = (d: Date) => d.toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Kolkata" });

// ---------- Signing in ----------

const WRONG = "Email, password or code is not right.";
/** Costs the same time as a real check. */
const NO_PASSWORD = bcrypt.hashSync("no-such-password", 12);

export async function adminLoginAction(_prev: AdminState, formData: FormData): Promise<AdminState> {
  void _prev;
  const email = read(formData, "email").toLowerCase().slice(0, 200);
  const password = String(formData.get("password") ?? "").slice(0, 200);
  const code = read(formData, "totpCode").slice(0, 40);
  if (!email || !password) return { error: "Enter your email and password." };
  if (!(await allowAttempt("admin-login", { limit: 20, windowSeconds: 900 }, { key: email, limit: 5, windowSeconds: 900 }))) return { error: TOO_MANY };

  const admin = await prisma.adminUser.findUnique({ where: { email } });
  const passwordFits = await bcrypt.compare(password, admin?.passwordHash ?? NO_PASSWORD);
  const refuse = async (why: string): Promise<AdminState> => {
    if (admin) await auditAdmin(prisma, admin.id, "ADMIN_LOGIN_FAILED", "AdminUser", admin.id, { why });
    return { error: WRONG };
  };
  if (!admin || !admin.isActive || !passwordFits) return refuse(passwordFits ? "switched off" : "password");

  if (!admin.totpSecretEnc) {
    await startEnrolment(admin.id);
    redirect("/admin/enrol");
  }
  let how = "app";
  if (/^\d{3}\s?\d{3}$/.test(code)) {
    // A code works once, so one that was watched over the shoulder is worthless.
    if (!verifyTotpCode(readTotpSecret(admin), code) || !(await allowAttempt("admin-code", null, { key: `${admin.id}:${code.replace(/\s/g, "")}`, limit: 1, windowSeconds: 120 }))) return refuse("code");
  } else {
    const hash = hashRecoveryCode(code);
    const { count } = await prisma.adminUser.updateMany({ where: { id: admin.id, recoveryCodeHashes: { has: hash } }, data: { recoveryCodeHashes: admin.recoveryCodeHashes.filter((h) => h !== hash) } });
    if (count === 0) return refuse("code");
    how = "recovery code";
  }
  await setAdminSessionCookie(admin.id);
  await auditAdmin(prisma, admin.id, "ADMIN_LOGIN", "AdminUser", admin.id, { how });
  redirect("/admin");
}

/** Connects the authenticator app; from now on nobody signs in without it. */
export async function confirmAdminTotpAction(_prev: AdminState, formData: FormData): Promise<AdminState> {
  void _prev;
  const enrolment = await readEnrolment();
  if (!enrolment) return { error: "This page has ended. Sign in again." };
  const { admin, secret } = enrolment;
  if (!(await allowAttempt("admin-enrol", null, { key: admin.id, limit: 10, windowSeconds: 900 }))) return { error: TOO_MANY };
  if (!verifyTotpCode(secret, read(formData, "code"))) return { error: "This code is not right. Wait for the next one and try again." };
  const codes = newRecoveryCodes();
  const { count } = await prisma.adminUser.updateMany({ where: { id: admin.id, totpSecretEnc: null }, data: { totpSecretEnc: encryptSecret(secret, totpContext(admin.id)), recoveryCodeHashes: codes.map(hashRecoveryCode) } });
  if (count === 0) return { error: "An app is connected already. Sign in with its code." };
  await auditAdmin(prisma, admin.id, "ADMIN_APP_CONNECTED", "AdminUser", admin.id);
  await endEnrolment();
  await setAdminSessionCookie(admin.id);
  return { error: null, codes };
}

export async function adminLogoutAction(): Promise<void> {
  await clearAdminSessionCookie();
  redirect("/admin/login");
}

// ---------- One store ----------

export async function toggleStoreSuspensionAction(storeId: string, suspend: boolean, _prev: AdminState, formData: FormData): Promise<AdminState> {
  return change("STORES", async (admin) => {
    const reason = reasonSchema.parse(read(formData, "reason"));
    const status = await prisma.$transaction(async (tx) => {
      const store = await tx.store.findUnique({ where: { id: storeId }, select: { status: true, deletionRequestedAt: true } });
      if (!store) throw new AdminError("This store does not exist.");
      if (store.deletionRequestedAt) throw new AdminError("The owner has closed this store. Only the owner can reopen it.");
      if ((store.status === "SUSPENDED") === suspend) throw new AdminError(suspend ? "This store is suspended already." : "This store is not suspended.");
      let next: "SUSPENDED" | "ACTIVE" | "DRAFT" = "SUSPENDED";
      if (!suspend) {
        // Back to what it was: a store that was never opened does not go live by this.
        const record = await tx.adminAuditLog.findFirst({ where: { action: "STORE_SUSPENDED", targetId: storeId }, orderBy: { createdAt: "desc" } });
        next = (record?.metadata as { previous?: string } | null)?.previous === "ACTIVE" ? "ACTIVE" : "DRAFT";
      }
      const { count } = await tx.store.updateMany({ where: { id: storeId, status: store.status }, data: { status: next } });
      if (count === 0) throw new AdminError("The store changed in this moment. Try again.");
      await auditAdmin(tx, admin.id, suspend ? "STORE_SUSPENDED" : "STORE_REACTIVATED", "Store", storeId, { previous: store.status, reason });
      return next;
    });
    await logActivity({ storeId, action: suspend ? "SUSPENDED_BY_SHOPIT" : "REACTIVATED_BY_SHOPIT", entityType: "Store", entityId: storeId, metadata: { reason } });
    return suspend ? "Suspended. Shoppers cannot open the store and its team can only look." : status === "ACTIVE" ? "The store is open again." : "The store is no longer suspended. It was not live before, so it stays private.";
  });
}

export async function extendStoreTrialAction(storeId: string, _prev: AdminState, formData: FormData): Promise<AdminState> {
  return change("MONEY", async (admin) => {
    const days = z.coerce.number().int().min(1, "Between 1 and 90 days.").max(90, "Between 1 and 90 days.").parse(read(formData, "days"));
    const end = await extendTrial(storeId, days);
    await auditAdmin(prisma, admin.id, "TRIAL_EXTENDED", "Store", storeId, { days });
    return `The trial now ends on ${day(end)}.`;
  });
}

export async function giveStorePlanAction(storeId: string, _prev: AdminState, formData: FormData): Promise<AdminState> {
  return change("MONEY", async (admin) => {
    const months = z.coerce.number().int().min(1, "Between 1 and 24 months.").max(24, "Between 1 and 24 months.").parse(read(formData, "months"));
    const reason = reasonSchema.parse(read(formData, "reason"));
    const planId = read(formData, "planId");
    const end = await givePlan(storeId, planId, months);
    await auditAdmin(prisma, admin.id, "PLAN_GIVEN", "Store", storeId, { planId, months, reason });
    return `The store has this plan without payment until ${day(end)}.`;
  });
}

export async function sendOwnerResetAction(storeId: string): Promise<AdminState> {
  return change("STORES", async (admin) => {
    const store = await prisma.store.findUnique({ where: { id: storeId }, select: { owner: { select: { id: true, email: true } } } });
    if (!store) throw new AdminError("This store does not exist.");
    await sendPasswordReset(store.owner);
    await auditAdmin(prisma, admin.id, "OWNER_RESET_SENT", "Store", storeId);
    return "The owner gets an email with a link for a new password.";
  });
}

export async function addMerchantSupportNoteAction(storeId: string, _prev: AdminState, formData: FormData): Promise<AdminState> {
  return change("STORES", async (admin) => {
    const note = z.string().min(1, "Write a note.").max(2000, "Use at most 2,000 characters.").parse(read(formData, "note"));
    await prisma.$transaction(async (tx) => {
      await tx.merchantSupportNote.create({ data: { storeId, adminUserId: admin.id, note } });
      await auditAdmin(tx, admin.id, "SUPPORT_NOTE_ADDED", "Store", storeId);
    });
    return "Note saved. Merchants never see it.";
  });
}

/** Opens the dashboard of the store on the merchant host, read-only. The owner sees when, how long and why. */
export async function startSupportViewAction(storeId: string, _prev: AdminState, formData: FormData): Promise<AdminState> {
  let url = "";
  const result = await change("STORES", async (admin) => {
    const reason = reasonSchema.parse(read(formData, "reason"));
    if (!(await prisma.store.count({ where: { id: storeId } }))) throw new AdminError("This store does not exist.");
    const session = await prisma.$transaction(async (tx) => {
      const row = await tx.impersonationSession.create({ data: { adminUserId: admin.id, storeId, reason, expiresAt: new Date(Date.now() + SUPPORT_VIEW_MINUTES * 60_000) } });
      await auditAdmin(tx, admin.id, "SUPPORT_VIEW_STARTED", "Store", storeId, { reason, sessionId: row.id });
      return row;
    });
    await logActivity({ storeId, action: "SUPPORT_VIEW_STARTED", entityType: "Store", entityId: storeId, metadata: { reason, minutes: SUPPORT_VIEW_MINUTES } });
    // The two hosts share no cookie: a key that works once, for a minute, carries the permission over.
    url = `${getAppOrigin()}/api/support-view?key=${encodeURIComponent(createAdminToken(session.id, "shopit_support_view", 60))}`;
    return "";
  });
  return url ? { error: null, open: url } : result;
}

// ---------- The whole platform ----------

export async function createPlatformAnnouncementAction(_prev: AdminState, formData: FormData): Promise<AdminState> {
  return change("PLATFORM", async (admin) => {
    const input = z.object({ title: z.string().min(1, "Write a title.").max(120), body: z.string().min(1, "Write the message.").max(2000) }).parse({ title: read(formData, "title"), body: read(formData, "body") });
    await prisma.$transaction(async (tx) => {
      const row = await tx.platformAnnouncement.create({ data: input });
      await auditAdmin(tx, admin.id, "ANNOUNCEMENT_CREATED", "PlatformAnnouncement", row.id, { title: input.title });
    });
    return "All merchants see it in their dashboard now.";
  });
}

export async function setPlatformAnnouncementActiveAction(id: string, isActive: boolean): Promise<AdminState> {
  return change("PLATFORM", async (admin) => {
    await prisma.$transaction(async (tx) => {
      if ((await tx.platformAnnouncement.updateMany({ where: { id }, data: { isActive } })).count === 0) throw new AdminError("This message does not exist.");
      await auditAdmin(tx, admin.id, isActive ? "ANNOUNCEMENT_SHOWN" : "ANNOUNCEMENT_HIDDEN", "PlatformAnnouncement", id);
    });
    return isActive ? "Shown." : "Hidden.";
  });
}

const rupees = (label: string, min: number) => z.coerce.number({ error: `${label}: enter a number.` }).min(min, `${label}: at least ₹${min}.`).max(10_00_000).transform((r) => Math.round(r * 100));
const whole = (label: string, min: number, max: number) => z.coerce.number({ error: `${label}: enter a number.` }).int().min(min, `${label}: at least ${min}.`).max(max, `${label}: at most ${max}.`);
const planSchema = z.object({
  name: z.string().min(1, "Name the plan.").max(40), price: rupees("Price a month", 1), yearly: rupees("Price a year", 0), features: z.string().max(1000).transform((t) => t.split("\n").map((l) => l.trim()).filter(Boolean).slice(0, 10)),
  maxProducts: whole("Products", 1, 100_000), maxStaff: whole("People", 1, 1000), analyticsHistoryDays: whole("Days of reports", 1, 3650),
});

/** New prices are for new choices; a subscription that runs keeps the price the merchant agreed to. Limits count for everybody at once. */
export async function savePlanAction(planId: string, _prev: AdminState, formData: FormData): Promise<AdminState> {
  return change("PLATFORM", async (admin) => {
    const { name, price, yearly, features, ...limits } = planSchema.parse(Object.fromEntries(["name", "price", "yearly", "features", "maxProducts", "maxStaff", "analyticsHistoryDays"].map((k) => [k, read(formData, k)])));
    const before = await prisma.plan.findUnique({ where: { id: planId } });
    if (!before) throw new AdminError("This plan does not exist.");
    const entitlements = { ...DEFAULT_STARTER_ENTITLEMENTS, ...(before.entitlements as object), ...limits, customDomain: formData.get("customDomain") === "on", removePoweredBy: formData.get("removePoweredBy") === "on" };
    await prisma.$transaction(async (tx) => {
      await tx.plan.update({ where: { id: planId }, data: { name, priceInPaise: price, yearlyPriceInPaise: yearly, features, entitlements } });
      await auditAdmin(tx, admin.id, "PLAN_CHANGED", "Plan", planId, { from: { price: before.priceInPaise, yearly: before.yearlyPriceInPaise, entitlements: before.entitlements }, to: { price, yearly, entitlements } });
    });
    return "Saved. New prices are for merchants who choose the plan from now on.";
  });
}

export async function savePlanCouponAction(_prev: AdminState, formData: FormData): Promise<AdminState> {
  return change("MONEY", async (admin) => {
    const code = z.string().regex(/^[A-Z0-9-]{3,30}$/, "Use 3 to 30 letters, numbers or lines for the code.").parse(read(formData, "code").toUpperCase());
    const data = {
      discountPercent: whole("Discount", 1, 90).parse(read(formData, "percent")), maxRedemptions: read(formData, "limit") ? whole("Limit", 1, 1_000_000).parse(read(formData, "limit")) : null,
      expiresAt: read(formData, "until") ? new Date(`${z.iso.date("Choose a date.").parse(read(formData, "until"))}T23:59:59+05:30`) : null, isActive: formData.get("isActive") === "on",
    };
    await prisma.$transaction(async (tx) => {
      const row = await tx.planCoupon.upsert({ where: { code }, create: { code, ...data }, update: data });
      await auditAdmin(tx, admin.id, "PLAN_COUPON_SAVED", "PlanCoupon", row.id, { code, percent: data.discountPercent, limit: data.maxRedemptions, isActive: data.isActive });
    });
    return `${code} is saved.`;
  });
}

export async function setTemplateEnabledAction(templateKey: string, isEnabled: boolean): Promise<AdminState> {
  return change("PLATFORM", async (admin) => {
    await prisma.$transaction(async (tx) => {
      if (!isEnabled && (await tx.template.count({ where: { isEnabled: true } })) <= 1) throw new AdminError("One template has to stay available.");
      if ((await tx.template.updateMany({ where: { key: templateKey }, data: { isEnabled } })).count === 0) throw new AdminError("This template does not exist.");
      await auditAdmin(tx, admin.id, isEnabled ? "TEMPLATE_ENABLED" : "TEMPLATE_DISABLED", "Template", templateKey);
    });
    return isEnabled ? "Merchants can choose it." : "New stores cannot choose it. Stores that use it are not changed.";
  });
}

export async function retryWebhookEventAction(logId: string): Promise<AdminState> {
  return change("STORES", async (admin) => {
    const log = await prisma.webhookEventLog.findUnique({ where: { id: logId }, select: { provider: true, payload: true } });
    if (log && Object.keys(log.payload as object).length === 0) throw new AdminError("This message is older than 30 days; its content has been removed.");
    const { count } = await prisma.webhookEventLog.updateMany({ where: { id: logId, status: "FAILED" }, data: { status: "RECEIVED", errorMessage: null, processedAt: null } });
    if (!log || count === 0) throw new AdminError("This message has not failed.");
    await auditAdmin(prisma, admin.id, "WEBHOOK_RETRIED", "WebhookEventLog", logId);
    if (log.provider === BILLING_PROVIDER) await workOnBillingEvent(logId);
    else await processWebhookSoon(logId);
    return "Tried again. See below whether it worked.";
  });
}

export async function retryJobAction(queueName: string, jobId: string): Promise<AdminState> {
  return change("STORES", async (admin) => {
    const name = z.enum(Object.values(SHOPIT_QUEUES) as [string, ...string[]]).parse(queueName) as (typeof SHOPIT_QUEUES)[keyof typeof SHOPIT_QUEUES];
    const job = await getQueue(name)?.getJob(jobId);
    if (!job || !(await job.isFailed())) throw new AdminError("This job is not waiting any more.");
    await job.retry();
    await auditAdmin(prisma, admin.id, "JOB_RETRIED", "Job", `${name}:${jobId}`);
    return "The job runs again.";
  });
}

// ---------- The team ----------

export async function createAdminUserAction(_prev: AdminState, formData: FormData): Promise<AdminState> {
  return change("PLATFORM", async (admin) => {
    const { email, name, role } = z.object({ email: z.email("Enter an email address.").transform((e) => e.toLowerCase()), name: z.string().min(1, "Enter a name.").max(80), role: z.enum(ADMIN_ROLES) }).parse({ email: read(formData, "email"), name: read(formData, "name"), role: read(formData, "role") });
    if (await prisma.adminUser.count({ where: { email } })) throw new AdminError("Somebody with this address is on the team already.");
    const password = randomBytes(12).toString("base64url");
    await prisma.$transaction(async (tx) => {
      const row = await tx.adminUser.create({ data: { email, name, role, passwordHash: await bcrypt.hash(password, 12) } });
      await auditAdmin(tx, admin.id, "ADMIN_CREATED", "AdminUser", row.id, { email, role });
    });
    return `${email} can sign in with this password, shown only now: ${password} . They connect an authenticator app the first time.`;
  });
}

export async function setAdminUserActiveAction(adminUserId: string, isActive: boolean): Promise<AdminState> {
  return change("PLATFORM", async (admin) => {
    if (adminUserId === admin.id) throw new AdminError("You cannot switch yourself off.");
    await prisma.$transaction(async (tx) => {
      if ((await tx.adminUser.updateMany({ where: { id: adminUserId }, data: { isActive } })).count === 0) throw new AdminError("This person is not on the team.");
      await auditAdmin(tx, admin.id, isActive ? "ADMIN_ENABLED" : "ADMIN_DISABLED", "AdminUser", adminUserId);
    });
    return isActive ? "They can sign in again." : "They are signed out and cannot come back.";
  });
}

/** For a lost phone without recovery codes: the next sign-in connects a new app. */
export async function resetAdminTotpAction(adminUserId: string): Promise<AdminState> {
  return change("PLATFORM", async (admin) => {
    if (adminUserId === admin.id) throw new AdminError("Ask another administrator to do this for you.");
    await prisma.$transaction(async (tx) => {
      if ((await tx.adminUser.updateMany({ where: { id: adminUserId }, data: { totpSecretEnc: null, recoveryCodeHashes: [] } })).count === 0) throw new AdminError("This person is not on the team.");
      await auditAdmin(tx, admin.id, "ADMIN_APP_RESET", "AdminUser", adminUserId);
    });
    return "They connect a new app at the next sign-in.";
  });
}
