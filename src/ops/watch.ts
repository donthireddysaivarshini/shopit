import "dotenv/config";
import { statfs } from "node:fs/promises";
import { Memory, findProblems, type Facts } from "./checks";
import { recentBadSignatures } from "@/lib/bad-signatures";
import { prisma } from "@/lib/db";
import { getPlatformEmailProvider } from "@/lib/email/provider";
import { exitOnEnvProblems } from "@/lib/env-check";
import { getQueue, SHOPIT_QUEUES, WORKER_HEARTBEAT_KEY } from "@/lib/queues";
import { getRedisProducer } from "@/lib/redis";

/**
 * The watchman (AC-OPS-06). Runs beside the website, so it sees everything except its own server going
 * down: for that, WATCH_PING_URL is called after each round, and a service outside alarms when calls stop.
 */
const EVERY = Math.max(5, Number(process.env.WATCH_INTERVAL_SECONDS) || 60) * 1000;
const SITE = process.env.WATCH_SITE_URL || "http://web:3000/api/ready";
const HOUR = 3_600_000;
const maybe = async <T>(work: Promise<T>): Promise<T | null> => {
  try {
    return await Promise.race([work, new Promise<never>((_, no) => setTimeout(() => no(new Error("timeout")), 15_000).unref())]);
  } catch {
    return null;
  }
};

async function measure(): Promise<Facts> {
  const now = Date.now();
  const hour = new Date(now - HOUR);
  const redis = getRedisProducer();
  const [ready, beat, backup, disk, connections, jobs, payments, badSignatures, certificates, emails] = await Promise.all([
    maybe(fetch(SITE, { signal: AbortSignal.timeout(10_000) }).then((r) => r.ok)),
    maybe(redis!.get(WORKER_HEARTBEAT_KEY)), maybe(redis!.get("shopit:backup:last")), maybe(statfs("/")),
    maybe(prisma.$queryRaw<{ used: number }[]>`SELECT (SELECT COUNT(*) FROM pg_stat_activity)::float8 * 100 / current_setting('max_connections')::float8 AS used`),
    maybe(Promise.all(Object.values(SHOPIT_QUEUES).map(async (name) => {
      const queue = getQueue(name)!;
      const [[oldest], failed] = await Promise.all([queue.getWaiting(0, 0), queue.getFailed(0, 200)]);
      return { waiting: oldest ? now - oldest.timestamp : 0, failed: failed.filter((j) => (j?.finishedOn ?? 0) > now - HOUR).length };
    }))),
    maybe(prisma.payment.groupBy({ by: ["status"], where: { purpose: "STOREFRONT_ORDER", provider: { in: ["RAZORPAY", "PHONEPE"] }, createdAt: { gte: hour, lt: new Date(now - 10 * 60_000) } }, _count: true })),
    maybe(recentBadSignatures(now)),
    maybe(prisma.domain.findMany({ where: { type: "CUSTOM", status: "VERIFIED", sslStatus: "ACTIVE", tlsExpiresAt: { lt: new Date(now + 14 * 24 * HOUR) } }, select: { hostname: true }, take: 20 })),
    maybe(prisma.notificationLog.groupBy({ by: ["status"], where: { createdAt: { gte: new Date(now - 24 * HOUR) }, status: { in: ["SENT", "DELIVERED", "FAILED", "BOUNCED"] } }, _count: true })),
  ]);
  const total = <T extends { status: string; _count: number }>(rows: T[] | null, ...states: string[]) => (rows ?? []).filter((r) => states.length === 0 || states.includes(r.status)).reduce((s, r) => s + r._count, 0);
  return {
    ready: ready === true, workerAgeSeconds: beat ? (now - Number(beat)) / 1000 : null,
    oldestJobMinutes: jobs && Math.max(...jobs.map((j) => j.waiting)) / 60_000, failedJobs: jobs && jobs.reduce((s, j) => s + j.failed, 0),
    backupAgeHours: process.env.BACKUP_PASSPHRASE ? (backup ? (now - Number(backup)) / HOUR : now - started > 26 * HOUR ? Infinity : null) : null,
    connectionsPercent: connections?.[0]?.used ?? null, diskPercent: disk && (1 - disk.bavail / disk.blocks) * 100,
    paymentTries: total(payments), paymentSuccesses: total(payments, "SUCCESS"), badSignatures: badSignatures ?? 0, endingCertificates: (certificates ?? []).map((d) => d.hostname),
    emailsSent: total(emails, "SENT", "DELIVERED"), emailsBad: total(emails, "FAILED", "BOUNCED"),
  };
}

async function tell(messages: string[]): Promise<void> {
  const text = messages.join("\n");
  console.error(`[watch] ${text}`);
  const to = process.env.ALERT_EMAIL?.trim();
  if (to) {
    const result = await maybe(getPlatformEmailProvider().send({ to, subject: `Shopit: ${messages[0].slice(0, 120)}`, text }));
    if (!result?.ok) console.error("[watch] the alert could not be sent by email");
  }
  const hook = process.env.ALERT_WEBHOOK_URL?.trim();
  if (hook && !(await maybe(fetch(hook, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text }) })))?.ok) console.error("[watch] the alert could not be sent to the webhook");
}

const started = Date.now();
async function main(): Promise<void> {
  const memory = new Memory();
  if (!process.env.ALERT_EMAIL && !process.env.ALERT_WEBHOOK_URL) console.error("[watch] ALERT_EMAIL is empty: alerts are only written here.");
  console.log("[watch] ready.");
  for (;;) {
    const messages = memory.update(findProblems(await measure()), Date.now());
    if (messages.length > 0) await tell(messages);
    if (process.env.WATCH_PING_URL) await maybe(fetch(process.env.WATCH_PING_URL));
    await new Promise((r) => setTimeout(r, EVERY));
  }
}
process.on("SIGTERM", () => process.exit(0));
exitOnEnvProblems();
void main();
