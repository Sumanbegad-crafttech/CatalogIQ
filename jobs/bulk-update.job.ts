import type { PrismaClient } from "@prisma/client";
import defaultDb from "../app/db.server";
import { unauthenticated } from "../app/shopify.server";
import { type AdminGraphQLClient } from "../app/services/shopify.server";
import {
  applyApprovedSuggestion,
  type ApplySuggestionResult,
} from "../app/services/product-update.server";
import {
  getJobQueue,
  type EnqueuedJobPayload,
} from "../app/services/queue.server";

export interface BulkUpdateJobDeps {
  db?: PrismaClient;
  getAdminClient?: (shopDomain: string) => Promise<AdminGraphQLClient>;
}

/**
 * Safe, resumable, idempotent bulk update job.
 * Only processes suggestions with status APPROVED or EDITED_APPROVED
 * belonging strictly to `payload.shopId`.
 * One failed item never stops the remaining batch.
 */
export async function runBulkUpdateJob(
  payload: EnqueuedJobPayload,
  deps: BulkUpdateJobDeps = {},
) {
  const db = deps.db ?? defaultDb;
  const requestedIds = Array.isArray(payload.options?.suggestionIds)
    ? (payload.options.suggestionIds as string[])
    : [];

  const shop = await db.shop.findUnique({ where: { id: payload.shopId } });
  if (!shop) {
    throw new Error(`Shop not found for bulk update job ${payload.jobId}`);
  }

  await db.backgroundJob.updateMany({
    where: { id: payload.jobId, shopId: shop.id },
    data: {
      status: "RUNNING",
      totalItems: requestedIds.length,
      startedAt: new Date(),
      errorSummary: null,
    },
  });

  const admin = deps.getAdminClient
    ? await deps.getAdminClient(shop.shopDomain)
    : (await unauthenticated.admin(shop.shopDomain)).admin;

  let processedItems = 0;
  let successItems = 0;
  let failedItems = 0;
  const errors: string[] = [];
  const results: ApplySuggestionResult[] = [];

  for (const suggestionId of requestedIds) {
    processedItems += 1;
    try {
      const res = await applyApprovedSuggestion(shop.id, suggestionId, {
        db,
        admin,
      });
      results.push(res);
      if (res.status === "APPLY_FAILED") {
        failedItems += 1;
        errors.push(`${res.fieldKey} (${suggestionId}): ${res.errorMessage}`);
      } else {
        successItems += 1;
      }
    } catch (err) {
      failedItems += 1;
      const msg = err instanceof Error ? err.message : String(err);
      errors.push(`Suggestion ${suggestionId}: ${msg}`);
      results.push({
        suggestionId,
        productId: "",
        fieldKey: "",
        status: "APPLY_FAILED",
        previousValue: null,
        newValue: null,
        errorMessage: msg,
      });
    }

    await db.backgroundJob.updateMany({
      where: { id: payload.jobId, shopId: shop.id },
      data: {
        processedItems,
        successItems,
        failedItems,
      },
    });
  }

  const finalStatus =
    failedItems > 0
      ? successItems > 0
        ? "COMPLETED_WITH_ERRORS"
        : "FAILED"
      : "COMPLETED";

  await db.backgroundJob.updateMany({
    where: { id: payload.jobId, shopId: shop.id },
    data: {
      status: finalStatus,
      totalItems: requestedIds.length,
      processedItems,
      successItems,
      failedItems,
      errorSummary: errors.length > 0 ? errors.slice(0, 10).join(" | ") : null,
      completedAt: new Date(),
    },
  });

  return {
    status: finalStatus,
    totalItems: requestedIds.length,
    processedItems,
    successItems,
    failedItems,
    errors,
    results,
  };
}

let bulkHandlerRegistered = false;

export function registerBulkUpdateHandler(): void {
  if (bulkHandlerRegistered) return;
  const queue = getJobQueue();
  queue.registerHandler("BULK_UPDATE", async (payload) => {
    await runBulkUpdateJob(payload);
  });
  bulkHandlerRegistered = true;
}

export async function enqueueBulkUpdate(
  shopId: string,
  suggestionIds: string[],
  db: PrismaClient = defaultDb,
) {
  const uniqueIds = Array.from(new Set(suggestionIds.filter(Boolean)));
  registerBulkUpdateHandler();

  const job = await db.backgroundJob.create({
    data: {
      shopId,
      type: "BULK_UPDATE",
      status: "QUEUED",
      totalItems: uniqueIds.length,
      payload: { shopId, suggestionIds: uniqueIds },
    },
  });

  const queue = getJobQueue();
  const { queueJobId } = await queue.enqueue({
    jobId: job.id,
    shopId,
    type: "BULK_UPDATE",
    options: { suggestionIds: uniqueIds },
  });

  const updated = await db.backgroundJob.update({
    where: { id: job.id },
    data: { queueJobId },
  });

  return { job: updated };
}
