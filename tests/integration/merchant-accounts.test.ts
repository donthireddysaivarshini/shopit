import bcrypt from "bcryptjs";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/db";
import { cookieJar } from "../lib/request-context";
import { createTwoStoreFixture, type TwoStoreFixture } from "../fixtures/two-stores";

/** Phase 2: AC-AUTH-01, 02, 04, 05, 06, AC-STAFF-01 and AU-14. */
const session = vi.hoisted(() => ({ id: "", email: "", name: "M", sessionVersion: 1 }));
const signIn = vi.hoisted(() => vi.fn());
vi.mock("next/headers", async () => (await import("../lib/request-context")).nextHeadersMock);
vi.mock("next/cache", () => ({ revalidatePath: vi.fn(), updateTag: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`NEXT_REDIRECT:${url}`);
  },
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
}));
// Messages are delivered at once here; the queue itself is covered by email-outbox.test.ts.
vi.mock("@/lib/queues", async (original) => ({ ...(await original<typeof import("@/lib/queues")>()), getQueue: () => null }));
vi.mock("next-auth", () => ({ AuthError: class AuthError extends Error {} }));
vi.mock("@/lib/auth", () => ({
  auth: async () => (session.id ? { user: { ...session } } : null),
  signIn,
  signOut: vi.fn(async () => undefined),
}));

import { AuthError } from "next-auth";
import {
  changePasswordAction,
  confirmEmailChangeAction,
  linkGoogleAction,
  loginAction,
  requestEmailChangeAction,
  requestPasswordResetAction,
  signupAction,
  verifySignupAction,
} from "@/lib/actions/auth-actions";
import { toggleStoreSuspensionAction } from "@/lib/actions/admin-actions";
import { publishStoreAction } from "@/lib/actions/onboarding-actions";
import { acceptInviteAction, inviteStaffAction } from "@/lib/actions/staff-actions";
import { cancelStoreDeletionAction, requestStoreDeletionAction } from "@/lib/actions/store-actions";
import { clearCapturedEmails, getCapturedEmails } from "@/lib/email/provider";
import { GOOGLE_LINK_COOKIE, readSessionTicket, setFlowCookie } from "@/lib/flow-cookies";
import { decideGoogleSignIn } from "@/lib/google-sign-in";
import { resetMemoryRateLimitsForTests } from "@/lib/rate-limit";

vi.mock("@/lib/admin-auth", async (original) => ({
  ...(await original<typeof import("@/lib/admin-auth")>()),
  requireAdmin: async () => prisma.adminUser.findFirstOrThrow(),
}));

const form = (entries: Record<string, string>) => {
  const fd = new FormData();
  Object.entries(entries).forEach(([k, v]) => fd.set(k, v));
  return fd;
};
const redirectOf = (p: Promise<unknown>) =>
  p.then(() => null, (e: Error) => (e.message.startsWith("NEXT_REDIRECT:") ? e.message.slice(14) : Promise.reject(e)));

describe("Merchant accounts", () => {
  const run = Date.now();
  const mailOf = (name: string) => `${name}-${run}@acc.test`;
  const PASSWORD = "Correct-Horse-1";
  let fx: TwoStoreFixture;

  const codeFor = (to: string) => getCapturedEmails().filter((m) => m.to === to).at(-1)?.text.match(/\b\d{6}\b/)?.[0] ?? "";
  const signUp = (email: string, extra: Record<string, string> = {}) =>
    redirectOf(signupAction({ error: null }, form({ name: "New", email, password: PASSWORD, terms: "on", ...extra })));
  const makeUser = (name: string, data = {}) =>
    prisma.user.create({ data: { email: mailOf(name), name, passwordHash: bcrypt.hashSync(PASSWORD, 4), emailVerified: new Date(), ...data } });
  const actAs = (user: { id: string; email: string; sessionVersion?: number }) =>
    Object.assign(session, { id: user.id, email: user.email, sessionVersion: user.sessionVersion ?? 1 });

  beforeAll(async () => {
    fx = await createTwoStoreFixture("acc");
    await prisma.adminUser.create({ data: { email: mailOf("admin"), name: "A", passwordHash: "x" } });
    const growth = await prisma.plan.findUniqueOrThrow({ where: { key: "growth" } });
    await prisma.subscription.create({ data: { storeId: fx.storeA.id, planId: growth.id, status: "ACTIVE" } });
    await prisma.user.update({
      where: { id: fx.storeA.ownerId },
      data: { emailVerified: new Date(), passwordHash: bcrypt.hashSync(PASSWORD, 4) },
    });
  });
  beforeEach(() => {
    cookieJar.clear();
    clearCapturedEmails();
    resetMemoryRateLimitsForTests();
    signIn.mockReset();
    signIn.mockResolvedValue(undefined);
    session.id = "";
  });
  afterAll(async () => {
    await prisma.adminAuditLog.deleteMany({ where: { adminUser: { email: mailOf("admin") } } });
    await prisma.adminUser.deleteMany({ where: { email: mailOf("admin") } });
    await prisma.subscription.deleteMany({ where: { storeId: fx.storeA.id } });
    await fx.cleanup();
    await prisma.notificationLog.deleteMany({ where: { recipient: { endsWith: "@acc.test" } } });
    await prisma.user.deleteMany({ where: { email: { endsWith: `-${run}@acc.test` } } });
  });

  it("creates the account only after the emailed code, then opens the chosen template", async () => {
    const email = mailOf("new");
    expect(await signUp(email, { template: "fashion" })).toBe("/signup/verify");
    expect(await prisma.user.findUnique({ where: { email } })).toBeNull();
    expect((await verifySignupAction({ error: null }, form({ code: "000000" }))).error).toMatch(/not right/);

    expect(await redirectOf(verifySignupAction({ error: null }, form({ code: codeFor(email) })))).toBe("/dashboard/stores/new?template=fashion");
    const user = await prisma.user.findUniqueOrThrow({ where: { email } });
    expect(user.emailVerified).not.toBeNull();
    expect(user.termsAcceptedAt).not.toBeNull();
    expect(readSessionTicket(signIn.mock.calls[0][1].ticket)).toBe(user.id);
  });

  it("answers the same for a known and an unknown address", async () => {
    const known = await makeUser("known");
    const knownAnswer = await signUp(known.email);
    const knownCode = await verifySignupAction({ error: null }, form({ code: "123456" }));
    const unknownAnswer = await signUp(mailOf("unknown"));
    const unknownCode = await verifySignupAction({ error: null }, form({ code: "000000" }));
    expect(knownAnswer).toBe(unknownAnswer);
    expect(knownCode).toEqual(unknownCode);
    expect(getCapturedEmails().find((m) => m.to === known.email)?.subject).toMatch(/already have/);
    expect((await prisma.user.findUniqueOrThrow({ where: { email: known.email } })).passwordHash).toBe(known.passwordHash);

    const reset = (email: string) => requestPasswordResetAction({ error: null, submitted: false }, form({ email }));
    vi.stubEnv("DEV_EXPOSE_TOKENS", "false");
    expect(await reset(known.email)).toEqual(await reset(mailOf("unknown2")));
    vi.unstubAllEnvs();

    signIn.mockRejectedValue(new AuthError());
    const login = (email: string) => loginAction({ error: null }, form({ email, password: "wrong" }));
    await prisma.user.update({ where: { id: known.id }, data: { lockedUntil: new Date(Date.now() + 60_000) } });
    expect(await login(known.email)).toEqual(await login(mailOf("unknown3")));
  });

  it("signing up first with somebody else's address leaves no working password behind", async () => {
    const email = mailOf("victim");
    await signUp(email, { password: "Attacker-Password-1" });
    cookieJar.clear(); // The attacker's browser is not the victim's browser.
    await signUp(email, { password: "Victim-Password-1" });
    await redirectOf(verifySignupAction({ error: null }, form({ code: codeFor(email) })));
    const user = await prisma.user.findUniqueOrThrow({ where: { email } });
    expect(await bcrypt.compare("Victim-Password-1", user.passwordHash!)).toBe(true);
    expect(await bcrypt.compare("Attacker-Password-1", user.passwordHash!)).toBe(false);
  });

  it("requires the terms and a long enough password, and limits attempts", async () => {
    const attempt = (over: Record<string, string>) =>
      signupAction({ error: null }, form({ name: "N", email: mailOf("limit"), password: PASSWORD, terms: "on", ...over }));
    expect((await attempt({ terms: "" })).error).toMatch(/terms/i);
    expect((await attempt({ password: "short" })).error).toMatch(/8 characters/);
    for (let i = 0; i < 3; i++) await redirectOf(attempt({}));
    expect((await attempt({})).error).toMatch(/Too many attempts/);
  });

  it("a second reset request cancels the first link", async () => {
    const user = await makeUser("reset");
    const ask = () => requestPasswordResetAction({ error: null, submitted: false }, form({ email: user.email }));
    await ask();
    await ask();
    expect(await prisma.passwordResetToken.count({ where: { userId: user.id, consumedAt: null } })).toBe(1);
  });

  it("changing the password needs the current one, ends other sessions and tells the owner", async () => {
    const user = await makeUser("pw");
    actAs(user);
    const change = (currentPassword: string) =>
      changePasswordAction({ error: null }, form({ currentPassword, newPassword: "Another-Pass-1", confirmPassword: "Another-Pass-1" }));
    expect((await change("wrong")).error).toMatch(/incorrect/);
    expect(await redirectOf(change(PASSWORD))).toBe("/dashboard/account?password-changed=1");
    expect((await prisma.user.findUniqueOrThrow({ where: { id: user.id } })).sessionVersion).toBe(2);
    expect(signIn).toHaveBeenCalledWith("credentials", expect.objectContaining({ password: "Another-Pass-1", redirect: false }));
    expect(getCapturedEmails().at(-1)).toMatchObject({ to: user.email, subject: expect.stringMatching(/password was changed/) });
  });

  it("a new email address works only after its code, and the old address is told", async () => {
    const user = await makeUser("mail");
    actAs(user);
    const next = mailOf("mail-new");
    const ask = (newEmail: string) => requestEmailChangeAction({ error: null, sentTo: null }, form({ newEmail, currentPassword: PASSWORD }));

    expect((await ask(next)).sentTo).toBe(next);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: user.id } })).email).toBe(user.email);
    const code = codeFor(next);
    expect((await confirmEmailChangeAction({ error: null }, form({ code: "000000" }))).error).toMatch(/not right/);
    expect(await redirectOf(confirmEmailChangeAction({ error: null }, form({ code })))).toBe("/login?email-changed=1");
    expect(await prisma.user.findUniqueOrThrow({ where: { id: user.id } })).toMatchObject({ email: next, pendingEmail: null, sessionVersion: 2 });
    expect(getCapturedEmails().at(-1)).toMatchObject({ to: user.email });

    // An address in use gives the same answer but sends no code.
    const other = await makeUser("mail-taken");
    actAs({ id: user.id, email: next, sessionVersion: 2 });
    clearCapturedEmails();
    expect((await ask(other.email)).error).toBeNull();
    expect(getCapturedEmails()).toHaveLength(0);
  });

  it("Google never opens an existing account without its password (AC-AUTH-04)", async () => {
    const user = await makeUser("google");
    const ask = (over = {}) => decideGoogleSignIn({ providerAccountId: `g-${run}`, email: user.email.toUpperCase(), emailVerified: true, ...over });
    expect(await ask()).toBe("LINK");
    expect(await ask({ emailVerified: false })).toBe("REFUSE");
    expect(await ask({ email: mailOf("google-new") })).toBe("ALLOW");

    await setFlowCookie(GOOGLE_LINK_COOKIE, { email: user.email, providerAccountId: `g-${run}` }, 600);
    signIn.mockRejectedValueOnce(new AuthError());
    expect((await linkGoogleAction({ error: null }, form({ password: "wrong" }))).error).toMatch(/incorrect/);
    expect(await ask()).toBe("LINK");
    expect(await redirectOf(linkGoogleAction({ error: null }, form({ password: PASSWORD })))).toBe("/dashboard");
    expect(await ask()).toBe("ALLOW");

    cookieJar.clear();
    expect((await linkGoogleAction({ error: null }, form({ password: PASSWORD }))).error).toMatch(/expired/);
  });

  it("an invite works once, only for its address, and a newer invite replaces it", async () => {
    const owner = await prisma.user.findUniqueOrThrow({ where: { id: fx.storeA.ownerId } });
    const staff = await makeUser("staff");
    const invite = async () => {
      actAs(owner);
      const res = await inviteStaffAction(fx.storeA.id, { error: null, inviteUrl: null }, form({ email: staff.email, role: "ORDER_STAFF" }));
      expect(res.error).toBeNull();
      return res.inviteUrl!.split("/").at(-1)!;
    };
    const first = await invite();
    const second = await invite();
    expect(getCapturedEmails().filter((m) => m.to === staff.email && m.text.includes(second))).toHaveLength(1);

    actAs(await makeUser("stranger"));
    expect((await acceptInviteAction(second, { error: null })).error).toMatch(/was sent to/);
    actAs(staff);
    expect((await acceptInviteAction(first, { error: null })).error).toMatch(/invalid/);
    const results = await Promise.all([1, 2, 3].map(() => acceptInviteAction(second, { error: null }).catch((e: Error) => e.message)));
    expect(results.filter((r) => typeof r === "string" && r.startsWith("NEXT_REDIRECT"))).toHaveLength(1);
    expect(await prisma.activityLog.count({ where: { storeId: fx.storeA.id, action: "STAFF_JOINED" } })).toBe(1);

    await prisma.user.update({ where: { id: owner.id }, data: { emailVerified: null } });
    actAs(owner);
    const res = await inviteStaffAction(fx.storeA.id, { error: null, inviteUrl: null }, form({ email: mailOf("x"), role: "MANAGER" }));
    expect(res.error).toMatch(/verify your own email/);
    await prisma.user.update({ where: { id: owner.id }, data: { emailVerified: new Date() } });
  });

  it("the owner closes and reopens a store; only the platform lifts a suspension", async () => {
    const owner = await prisma.user.findUniqueOrThrow({ where: { id: fx.storeA.ownerId } });
    const store = () => prisma.store.findUniqueOrThrow({ where: { id: fx.storeA.id } });
    const close = (over = {}) =>
      requestStoreDeletionAction(fx.storeA.id, { error: null }, form({ confirmName: name, password: PASSWORD, ...over }));
    const { name } = await store();
    const publish = () => publishStoreAction(fx.storeA.id, { error: null, success: null });

    actAs(await prisma.user.findUniqueOrThrow({ where: { email: mailOf("staff") } }));
    expect((await close()).error).toBeTruthy();
    actAs(owner);
    expect((await close({ confirmName: "Other" })).error).toMatch(/name/);
    expect((await close({ password: "wrong" })).error).toMatch(/Password/);
    expect((await close()).error).toBeNull();
    expect(await store()).toMatchObject({ status: "SUSPENDED", deletionRequestedAt: expect.any(Date) });
    expect((await publish()).error).toMatch(/closed/);
    await cancelStoreDeletionAction(fx.storeA.id);
    expect(await store()).toMatchObject({ status: "DRAFT", deletionRequestedAt: null });

    expect((await toggleStoreSuspensionAction(fx.storeA.id, true, { error: null }, form({ reason: "Test" }))).error).toBeNull();
    expect((await publish()).error).toMatch(/suspended/);
    await cancelStoreDeletionAction(fx.storeA.id);
    expect((await store()).status).toBe("SUSPENDED");
  });
});
