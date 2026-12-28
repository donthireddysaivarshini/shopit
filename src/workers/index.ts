import "dotenv/config";
import { Worker, type Job } from "bullmq";
import { createRedisWorkerConnection } from "../lib/redis";
import { exitOnEnvProblems } from "../lib/env-check";
import { SHOPIT_QUEUES, type SystemPingJobData } from "../lib/queues";

export const WORKER_HEARTBEAT_KEY = "shopit:worker:heartbeat";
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
    await pingWorker.close();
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
