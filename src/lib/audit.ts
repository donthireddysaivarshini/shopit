import { prisma } from "@/lib/db";
import type { Prisma } from "@/generated/prisma/client";

export type LogActivityInput = {
  storeId: string;
  actorUserId?: string | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  metadata?: Prisma.InputJsonValue;
};

export async function logActivity(input: LogActivityInput): Promise<void> {
  try {
    await prisma.activityLog.create({
      data: {
        storeId: input.storeId,
        actorUserId: input.actorUserId ?? null,
        action: input.action,
        entityType: input.entityType,
        entityId: input.entityId ?? null,
        metadata: input.metadata,
      },
    });
  } catch (err) {
    console.error("[audit] failed to record ActivityLog:", err instanceof Error ? err.message : err);
  }
}

