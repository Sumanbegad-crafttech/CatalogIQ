import type { PrismaClient } from "@prisma/client";
import defaultDb from "../app/db.server";
import {
  generateSuggestionsForProduct,
  type GenerateSuggestionsOptions,
} from "../app/services/ai-enrichment.server";
import {
  getJobQueue,
  type EnqueuedJobPayload,
} from "../app/services/queue.server";
import type { EnrichableField } from "../app/schemas/ai-enrichment.schema";

export interface AiEnrichmentJobDeps extends GenerateSuggestionsOptions {
  db?: PrismaClient;
}

/**
 * Batch AI enrichment background job.
 * Processes products one by one, recording partial failures without stopping the batch.
 */
export async function runAiEnrichmentJob(
  payload: EnqueuedJobPayload,
  deps: AiEnrichmentJobDeps = {},
) {
  const db = deps.db ?? defaultDb;
  const productIds = Array.isArray(payload.options?.productIds)
    ? (payload.options.productIds as string[])
    : [];
  const requestedFields = Array.isArray(payload.options?.requestedFields)
    ? (payload.options.requestedFields as EnrichableField[])
    : undefined;

  await db.backgroundJob.updateMany({
    where: { id: payload.jobId, shopId: payload.shopId },
    data: {
      status: "RUNNING",
      totalItems: productIds.length,
      startedAt: new Date(),
      errorSummary: null,
    },
  });

  let processedItems = 0;
  let successItems = 0;
  let failedItems = 0;
  const errors: string[] = [];

  for (const productId of productIds) {
    processedItems += 1;
    try {
      await generateSuggestionsForProduct(payload.shopId, productId, {
        db,
        provider: deps.provider,
        requestedFields,
        instructions: deps.instructions,
      });
      successItems += 1;
    } catch (err) {
      failedItems += 1;
      errors.push(
        `Product ${productId}: ${err instanceof Error ? err.message : String(err)}`,
      );
    }

    await db.backgroundJob.updateMany({
      where: { id: payload.jobId, shopId: payload.shopId },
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
    where: { id: payload.jobId, shopId: payload.shopId },
    data: {
      status: finalStatus,
      totalItems: productIds.length,
      processedItems,
      successItems,
      failedItems,
      errorSummary: errors.length > 0 ? errors.slice(0, 10).join(" | ") : null,
      completedAt: new Date(),
    },
  });

  return {
    status: finalStatus,
    totalItems: productIds.length,
    processedItems,
    successItems,
    failedItems,
    errors,
  };
}

let aiHandlerRegistered = false;

export function registerAiEnrichmentHandler(): void {
  if (aiHandlerRegistered) return;
  const queue = getJobQueue();
  queue.registerHandler("AI_ENRICHMENT", async (payload) => {
    await runAiEnrichmentJob(payload);
  });
  aiHandlerRegistered = true;
}

export async function enqueueAiEnrichment(
  shopId: string,
  productIds: string[],
  requestedFields?: EnrichableField[],
  db: PrismaClient = defaultDb,
) {
  registerAiEnrichmentHandler();

  const job = await db.backgroundJob.create({
    data: {
      shopId,
      type: "AI_ENRICHMENT",
      status: "QUEUED",
      totalItems: productIds.length,
      payload: { shopId, productIds, requestedFields },
    },
  });

  const queue = getJobQueue();
  const { queueJobId } = await queue.enqueue({
    jobId: job.id,
    shopId,
    type: "AI_ENRICHMENT",
    options: { productIds, requestedFields },
  });

  const updated = await db.backgroundJob.update({
    where: { id: job.id },
    data: { queueJobId },
  });

  return { job: updated };
}
