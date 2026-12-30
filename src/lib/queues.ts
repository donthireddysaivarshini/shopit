import { Queue } from "bullmq";
import { getRedisProducer } from "@/lib/redis";

export const SHOPIT_QUEUES = {
  SYSTEM_PING: "shopit-system-ping",
  NOTIFICATIONS: "shopit-notifications",
  MAINTENANCE: "shopit-maintenance",
  IMPORTS: "shopit-imports",
  PAYMENTS: "shopit-payments",
} as const;

export const WORKER_HEARTBEAT_KEY = "shopit:worker:heartbeat";

/** The worker writes a heartbeat that expires after 45 seconds. */
export async function isWorkerAlive(): Promise<boolean> {
  return Boolean(await getRedisProducer()?.get(WORKER_HEARTBEAT_KEY).catch(() => null));
}

export type QueueName = (typeof SHOPIT_QUEUES)[keyof typeof SHOPIT_QUEUES];

export type SystemPingJobData = {
  requestId: string;
  ts: number;
};

/** Ids only: job data is readable in Redis (API-14). */
export type NotificationJobData = { logId?: string };

const globalForQueues = globalThis as unknown as {
  queues: Partial<Record<QueueName, Queue>> | undefined;
};

export function getQueue<T = unknown>(name: QueueName): Queue<T> | null {
  const connection = getRedisProducer();
  if (!connection) return null;

  if (!globalForQueues.queues) {
    globalForQueues.queues = {};
  }
  if (!globalForQueues.queues[name]) {
    globalForQueues.queues[name] = new Queue(name, {
      connection,
      defaultJobOptions: {
        attempts: 3,
        backoff: { type: "exponential", delay: 2000 },
        removeOnComplete: { count: 200 },
        removeOnFail: { count: 500 },
      },
    });
  }
  return globalForQueues.queues[name] as Queue<T>;
}
