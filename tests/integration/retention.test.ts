import { afterAll, beforeAll, expect, it } from "vitest";
import { prisma } from "@/lib/db";
import { cleanUpOldData } from "@/lib/retention";
import { createTwoStoreFixture, type TwoStoreFixture } from "../fixtures/two-stores";

/** DATABASE_SCHEMA_AND_ERD §10: old logs and codes go, what is still needed stays. */
const DAY = 86_400_000;
const run = `ret_${Date.now()}`;
const ago = (days: number) => new Date(Date.now() - days * DAY);
let fx: TwoStoreFixture;
beforeAll(async () => void (fx = await createTwoStoreFixture("ret")));
afterAll(async () => {
  await prisma.notificationLog.deleteMany({ where: { recipient: `${run}@test.local` } });
  await prisma.webhookEventLog.deleteMany({ where: { eventId: { startsWith: run } } });
  await prisma.otpChallenge.deleteMany({ where: { target: run } });
  await fx.cleanup();
});

it("removes only what is past its time, twice without harm", async () => {
  const storeId = fx.storeA.id;
  const mail = (status: string, days: number) => prisma.notificationLog.create({ data: { storeId, eventType: "X", channel: "EMAIL", recipient: `${run}@test.local`, status, payload: { name: "Asha" }, createdAt: ago(days) } });
  const event = (status: string, days: number) => prisma.webhookEventLog.create({ data: { provider: "mock", eventId: `${run}_${status}_${days}`, eventType: "x", status, payload: { a: 1 }, receivedAt: ago(days) } });
  await prisma.analyticsEvent.createMany({ data: [10, 380, 400].map((d) => ({ storeId, eventType: "PAGE_VIEW", createdAt: ago(d) })) });
  await prisma.activityLog.createMany({ data: [10, 200].map((d) => ({ storeId, action: "A", entityType: "Store", createdAt: ago(d) })) });
  for (const [status, days] of [["SENT", 10], ["SENT", 40], ["SENT", 100], ["BOUNCED", 100], ["QUEUED", 100]] as const) await mail(status, days);
  for (const [status, days] of [["PROCESSED", 10], ["PROCESSED", 40], ["PROCESSED", 100], ["RECEIVED", 100]] as const) await event(status, days);
  await prisma.otpChallenge.createMany({ data: [0.5, 2].map((d) => ({ purpose: "SHOPPER_LOGIN" as const, target: run, codeHash: "x", expiresAt: ago(d) })) });

  await cleanUpOldData();
  expect(await prisma.analyticsEvent.count({ where: { storeId } })).toBe(2);
  expect(await prisma.activityLog.count({ where: { storeId } })).toBe(1);
  expect(await prisma.otpChallenge.count({ where: { target: run } })).toBe(1);
  const mails = await prisma.notificationLog.findMany({ where: { recipient: `${run}@test.local` }, orderBy: [{ status: "asc" }, { createdAt: "desc" }], select: { status: true, payload: true } });
  expect(mails).toEqual([{ status: "BOUNCED", payload: {} }, { status: "QUEUED", payload: { name: "Asha" } }, { status: "SENT", payload: { name: "Asha" } }, { status: "SENT", payload: {} }]);
  const events = await prisma.webhookEventLog.findMany({ where: { eventId: { startsWith: run } }, orderBy: { eventId: "asc" }, select: { status: true, payload: true } });
  expect(events).toEqual([{ status: "PROCESSED", payload: { a: 1 } }, { status: "PROCESSED", payload: {} }, { status: "RECEIVED", payload: { a: 1 } }]);
  expect((await cleanUpOldData()).ActivityLog).toBe(0);
});
