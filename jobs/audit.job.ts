import type { PrismaClient } from "@prisma/client";
import defaultDb from "../app/db.server";
import { runCatalogAudit } from "../app/services/audit.server";
import {
  getJobQueue,
  type EnqueuedJobPayload,
} from "../app/services/queue.server";

export async function runAuditJob(
  payload: EnqueuedJobPayload,
  db: PrismaClient = defaultDb,
) {
  await db.backgroundJob.updateMany({
    where: { id: payload.jobId, shopId: payload.shopId },
    data: {
      status: "RUNNING",
      startedAt: new Date(),
      errorSummary: null,
    },
  });

  const result = await runCatalogAudit(payload.shopId, {
    db,
    jobId: payload.jobId,
    onProgress: async ({ totalProducts, processedProducts }) => {
      if (processedProducts % 10 === 0 || processedProducts === totalProducts) {
        await db.backgroundJob.updateMany({
          where: { id: payload.jobId, shopId: payload.shopId },
          data: {
            totalItems: totalProducts,
            processedItems: processedProducts,
          },
        });
      }
    },
  });

  await db.backgroundJob.updateMany({
    where: { id: payload.jobId, shopId: payload.shopId },
    data: {
      status: result.status,
      totalItems: result.totalProducts,
      processedItems: result.processedProducts,
      successItems: result.processedProducts - result.errors.length,
      failedItems: result.errors.length,
      errorSummary:
        result.errors.length > 0 ? result.errors.slice(0, 10).join(" | ") : null,
      completedAt: new Date(),
    },
  });

  return result;
}

let auditHandlerRegistered = false;

export function registerAuditJobHandler(): void {
  if (auditHandlerRegistered) return;
  const queue = getJobQueue();
  queue.registerHandler("CATALOG_AUDIT", async (payload) => {
    await runAuditJob(payload);
  });
  auditHandlerRegistered = true;
}

/**
 * Creates a BackgroundJob and enqueues a deterministic catalog audit.
 * Idempotent guard prevents launching duplicate concurrent scans for the same shop.
 */
export async function enqueueCatalogAudit(
  shopId: string,
  db: PrismaClient = defaultDb,
) {
  const existing = await db.backgroundJob.findFirst({
    where: {
      shopId,
      type: "CATALOG_AUDIT",
      status: { in: ["QUEUED", "RUNNING"] },
    },
    orderBy: { createdAt: "desc" },
  });

  if (existing) {
    return { job: existing, alreadyRunning: true };
  }

  registerAuditJobHandler();

  const job = await db.backgroundJob.create({
    data: {
      shopId,
      type: "CATALOG_AUDIT",
      status: "QUEUED",
      payload: { shopId, triggeredAt: new Date().toISOString() },
    },
  });

  const queue = getJobQueue();
  const { queueJobId } = await queue.enqueue({
    jobId: job.id,
    shopId,
    type: "CATALOG_AUDIT",
  });

  const updated = await db.backgroundJob.update({
    where: { id: job.id },
    data: { queueJobId },
  });

  return { job: updated, alreadyRunning: false };
}
