import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/db";
import { clearCapturedEmails, getCapturedEmails } from "@/lib/email/provider";
import { deliverNotification, queueEmail, sweepNotifications } from "@/lib/notifications/outbox";

/** Phase 2, SHIPPING_AND_NOTIFICATION §13: no email is lost, none is sent twice. */
describe("Email outbox", () => {
  const key = () => `test:${Date.now()}:${Math.random()}`;
  const mail = (dedupeKey: string, extra: { notAfter?: Date } = {}) =>
    queueEmail(prisma, { type: "PASSWORD_RESET", vars: {}, secrets: { resetUrl: "https://x/reset?token=SECRET123" }, to: "a@example.com", dedupeKey, ...extra });
  const row = (id: string) => prisma.notificationLog.findUniqueOrThrow({ where: { id } });
  const answer = (status: number) => new Response(JSON.stringify({ id: "msg1" }), { status });

  beforeEach(() => clearCapturedEmails());
  afterEach(async () => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    await prisma.notificationLog.deleteMany({ where: { dedupeKey: { startsWith: "test:" } } });
  });

  it("keeps the link encrypted while waiting and removes it after sending", async () => {
    const id = (await mail(key()))!;
    const waiting = await row(id);
    expect(waiting.status).toBe("QUEUED");
    expect(JSON.stringify(waiting)).not.toContain("SECRET123");
    expect(await deliverNotification(id)).toBe("SENT");
    expect(getCapturedEmails()[0].text).toContain("SECRET123");
    expect(await row(id)).toMatchObject({ status: "SENT", secretEnc: null });
  });

  it("sends once for the same key and when several workers take the same job", async () => {
    const k = key();
    const id = (await mail(k))!;
    expect(await mail(k)).toBeNull();
    const results = await Promise.all(Array.from({ length: 5 }, () => deliverNotification(id)));
    expect(results.filter((r) => r === "SENT")).toHaveLength(1);
    expect(getCapturedEmails()).toHaveLength(1);
  });

  it("is not written when the change around it fails", async () => {
    const k = key();
    await expect(
      prisma.$transaction(async (tx) => {
        await queueEmail(tx, { type: "ACCOUNT_LOCKED", vars: { resetUrl: "u" }, to: "a@example.com", dedupeKey: k });
        throw new Error("rolled back");
      })
    ).rejects.toThrow("rolled back");
    expect(await prisma.notificationLog.count({ where: { dedupeKey: k } })).toBe(0);
  });

  it("tries again after a temporary error, waits longer each time, and gives up visibly", async () => {
    vi.stubEnv("RESEND_API_KEY", "k");
    vi.stubEnv("EMAIL_FROM", "s@example.com");
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async () => answer(503));
    const id = (await mail(key()))!;
    let now = new Date();
    expect(await deliverNotification(id, now)).toBe("RETRY");
    expect(await deliverNotification(id, now)).toBe("NOT_CLAIMED"); // Not due yet.
    for (const [minutes, result] of [[1, "RETRY"], [5, "RETRY"], [30, "FAILED"]] as const) {
      now = new Date(now.getTime() + minutes * 60_000);
      expect(await deliverNotification(id, now)).toBe(result);
    }
    expect(fetchSpy).toHaveBeenCalledTimes(4);
    expect(await row(id)).toMatchObject({ status: "FAILED", attempts: 4, errorMessage: "Resend HTTP 503", secretEnc: null });
    const key0 = (fetchSpy.mock.calls[0][1]!.headers as Record<string, string>)["Idempotency-Key"];
    expect(key0).toBe(id);
  });

  it("does not retry a refused message, and reports a missing provider as failed in production", async () => {
    vi.stubEnv("RESEND_API_KEY", "k");
    vi.stubEnv("EMAIL_FROM", "s@example.com");
    vi.spyOn(globalThis, "fetch").mockImplementation(async () => answer(422));
    expect(await deliverNotification((await mail(key()))!)).toBe("FAILED");

    vi.stubEnv("RESEND_API_KEY", "");
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("DEV_EXPOSE_TOKENS", "false");
    const id = (await mail(key()))!;
    expect(await deliverNotification(id)).toBe("FAILED");
    expect((await row(id)).errorMessage).toMatch(/not configured/);
  });

  it("the sweep sends messages whose job was lost, skips expired ones, and frees stuck ones once", async () => {
    const old = new Date(Date.now() - 20 * 60_000);
    const lost = (await mail(key()))!;
    const expired = (await mail(key(), { notAfter: old }))!;
    const stuck = (await mail(key()))!;
    const stuckTwice = (await mail(key()))!;
    const fresh = (await mail(key()))!;
    const age = (id: string, status: string, attempts: number) =>
      prisma.$executeRaw`UPDATE "NotificationLog" SET "updatedAt" = ${old}, status = ${status}, attempts = ${attempts} WHERE id = ${id}`;
    await age(lost, "QUEUED", 0);
    await age(stuck, "SENDING", 1);
    await age(stuckTwice, "SENDING", 2);

    await sweepNotifications();
    expect((await row(lost)).status).toBe("SENT");
    expect((await row(expired)).status).toBe("SKIPPED");
    expect((await row(stuckTwice)).status).toBe("FAILED");
    expect((await row(fresh)).status).toBe("QUEUED"); // Its job is still on the way.
    await age(stuck, "QUEUED", 1);
    await sweepNotifications();
    expect(await row(stuck)).toMatchObject({ status: "SENT", attempts: 2 });
  });
});
