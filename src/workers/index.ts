import "dotenv/config";
import { Worker, type Job } from "bullmq";
import { createRedisWorkerConnection } from "../lib/redis";
import { sendDuePurchases } from "../lib/tracking/server";
import { checkDueDomains } from "../lib/domains/lifecycle";
import { exitOnEnvProblems } from "../lib/env-check";
import { queueAvailableEmails } from "../lib/notifications/available";
import { queueLowStockEmails } from "../lib/notifications/low-stock";
import { deliverNotification, sweepNotifications } from "../lib/notifications/outbox";
import { releaseAbandonedCheckouts } from "../lib/orders/abandoned";
import { finishWaitingShipments } from "../lib/orders/shipments";
import { findLatePayments, settlePendingOrders, settlePendingRefunds } from "../lib/payments/reconcile";
import { processWebhookEvent, sweepWebhookEvents } from "../lib/payments/webhooks";
import { syncDueShipments, syncShipment } from "../lib/shipping/tracking";
import { refreshAllCollections } from "../lib/catalog/collections";
import { runProductImport } from "../lib/catalog/product-import";
import { sweepSubscriptions } from "../lib/billing/subscriptions";
import { sweepBillingEvents } from "../lib/billing/webhook";
import { cleanUpOldData } from "../lib/retention";
import { getQueue, SHOPIT_QUEUES, WORKER_HEARTBEAT_KEY, type NotificationJobData, type SystemPingJobData } from "../lib/queues";

const HEARTBEAT_INTERVAL_MS = 15_000;
const HEARTBEAT_TTL_SEC = 45;

async function startWorker() {
  const heartbeatRedis = createRedisWorkerConnection();

  const pingWorker = new Worker<SystemPingJobData>(
    SHOPIT_QUEUES.SYSTEM_PING,
    async (job: Job<SystemPingJobData>) => {
      return { ok: true, requestId: job.data.requestId, processedAt: Date.now() };
    },
    {
      connection: createRedisWorkerConnection(),
      concurrency: 5,
    }
  );

  pingWorker.on("failed", (job, err) => {
    console.error(`[worker] job ${job?.id} failed:`, err.message);
  });

  const notificationWorker = new Worker<NotificationJobData>(
    SHOPIT_QUEUES.NOTIFICATIONS,
    async (job: Job<NotificationJobData>) => {
      if (job.name === "notification.sweep") {
        await queueAvailableEmails();
        return sweepNotifications();
      }
      if (job.name === "notification.lowStock") return queueLowStockEmails();
      if (job.name === "tracking.purchases") return sendDuePurchases();
      return job.data.logId ? deliverNotification(job.data.logId) : null;
    },
    { connection: createRedisWorkerConnection(), concurrency: 5 }
  );
  notificationWorker.on("failed", (job, err) => {
    console.error(`[worker] ${job?.name} ${job?.data.logId ?? ""} failed:`, err.message);
  });
  // One schedule for all workers: the scheduler id makes repeated registration harmless.
  await getQueue(SHOPIT_QUEUES.NOTIFICATIONS)?.upsertJobScheduler(
    "notification.sweep",
    { every: 2 * 60_000 },
    { name: "notification.sweep", data: {} }
  );
  await getQueue(SHOPIT_QUEUES.NOTIFICATIONS)?.upsertJobScheduler("tracking.purchases", { every: 60_000 }, { name: "tracking.purchases", data: {} });
  // 9 in the morning in India.
  await getQueue(SHOPIT_QUEUES.NOTIFICATIONS)?.upsertJobScheduler("notification.lowStock", { pattern: "30 3 * * *" }, { name: "notification.lowStock", data: {} });

  const maintenanceWorker = new Worker(
    SHOPIT_QUEUES.MAINTENANCE,
    async (job: Job) => {
      if (job.name === "inventory.releaseExpired") return { ...(await releaseAbandonedCheckouts()), parcels: await finishWaitingShipments() };
      if (job.name === "shipment.syncDue") return syncDueShipments();
      if (job.name === "domains.check") return checkDueDomains();
      if (job.name === "data.cleanUp") return cleanUpOldData();
      if (job.name === "shipment.syncTracking") return syncShipment(String((job.data as { shipmentId?: string }).shipmentId));
      if (job.name === "collection.refresh") return refreshAllCollections();
      return null;
    },
    { connection: createRedisWorkerConnection(), concurrency: 1 }
  );
  maintenanceWorker.on("failed", (job, err) => console.error(`[worker] ${job?.name} failed:`, err.message));
  await getQueue(SHOPIT_QUEUES.MAINTENANCE)?.upsertJobScheduler(
    "inventory.releaseExpired",
    { every: 5 * 60_000 },
    { name: "inventory.releaseExpired", data: {} }
  );
  await getQueue(SHOPIT_QUEUES.MAINTENANCE)?.upsertJobScheduler(
    "collection.refresh",
    { every: 60 * 60_000 },
    { name: "collection.refresh", data: {} }
  );
  await getQueue(SHOPIT_QUEUES.MAINTENANCE)?.upsertJobScheduler("shipment.syncDue", { every: 60 * 60_000 }, { name: "shipment.syncDue", data: {} });

  await getQueue(SHOPIT_QUEUES.MAINTENANCE)?.upsertJobScheduler("domains.check", { every: 5 * 60_000 }, { name: "domains.check", data: {} });

  // 3 at night in India.
  await getQueue(SHOPIT_QUEUES.MAINTENANCE)?.upsertJobScheduler("data.cleanUp", { pattern: "30 21 * * *" }, { name: "data.cleanUp", data: {} });

  // Imports can take minutes, so they have their own lane and do not delay stock releases.
  const importWorker = new Worker<{ jobId: string }>(
    SHOPIT_QUEUES.IMPORTS,
    (job: Job<{ jobId: string }>) => runProductImport(job.data.jobId),
    { connection: createRedisWorkerConnection(), concurrency: 2 }
  );
  importWorker.on("failed", (job, err) => console.error(`[worker] import ${job?.data.jobId} failed:`, err.message));

  const paymentWorker = new Worker(
    SHOPIT_QUEUES.PAYMENTS,
    async (job: Job) => {
      if (job.name === "webhook.process") return processWebhookEvent(String((job.data as { logId?: string }).logId));
      if (job.name === "payments.settle") return { webhooks: await sweepWebhookEvents(), ...(await settlePendingOrders()) };
      if (job.name === "payments.refunds") return settlePendingRefunds();
      if (job.name === "payments.late") return findLatePayments();
      if (job.name === "billing.sweepSubscriptions") return sweepSubscriptions();
      if (job.name === "billing.webhooks") return sweepBillingEvents();
      return null;
    },
    { connection: createRedisWorkerConnection(), concurrency: 5 }
  );
  paymentWorker.on("failed", (job, err) => console.error(`[worker] ${job?.name} failed:`, err.message));
  for (const [name, every] of [["payments.settle", 5], ["payments.refunds", 60], ["payments.late", 24 * 60], ["billing.sweepSubscriptions", 60], ["billing.webhooks", 5]] as const) {
    await getQueue(SHOPIT_QUEUES.PAYMENTS)?.upsertJobScheduler(name, { every: every * 60_000 }, { name, data: {} });
  }

  const beat = async () => {
    try {
      await heartbeatRedis.set(WORKER_HEARTBEAT_KEY, String(Date.now()), "EX", HEARTBEAT_TTL_SEC);
    } catch (err) {
      console.error("[worker] heartbeat error:", err instanceof Error ? err.message : err);
    }
  };

  await beat();
  const timer = setInterval(beat, HEARTBEAT_INTERVAL_MS);

  const shutdown = async (signal: string) => {
    console.log(`[worker] received ${signal}, shutting down gracefully...`);
    clearInterval(timer);
    await Promise.all([pingWorker.close(), notificationWorker.close(), maintenanceWorker.close(), importWorker.close(), paymentWorker.close()]);
    await heartbeatRedis.quit();
    process.exit(0);
  };

  process.on("SIGTERM", () => void shutdown("SIGTERM"));
  process.on("SIGINT", () => void shutdown("SIGINT"));

  console.log("[worker] Shopit BullMQ worker ready.");
}

exitOnEnvProblems();
startWorker().catch((err) => {
  console.error("[worker] fatal startup error:", err);
  process.exit(1);
});
