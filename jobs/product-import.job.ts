import type { PrismaClient } from "@prisma/client";
import defaultDb from "../app/db.server";
import { unauthenticated } from "../app/shopify.server";
import {
  BULK_IMPORT_THRESHOLD,
  fetchAllProductsBulk,
  fetchAllProductsPaginated,
  fetchProductsCount,
  type AdminGraphQLClient,
  type NormalizedShopifyProduct,
} from "../app/services/shopify.server";
import {
  softDeleteMissingProducts,
  upsertShopifyProduct,
} from "../app/services/product-sync.server";
import {
  getJobQueue,
  type EnqueuedJobPayload,
} from "../app/services/queue.server";

export interface ProductImportJobDeps {
  db?: PrismaClient;
  getAdminClient?: (shopDomain: string) => Promise<AdminGraphQLClient>;
  bulkThreshold?: number;
}

/**
 * Core idempotent, shop-scoped product import runner.
 *
 * Security:
 * - Job payload contains ONLY `{ jobId, shopId, type, options }` — never access tokens.
 * - Admin client is obtained server-side from Shopify's offline session storage.
 */
export async function runProductImportJob(
  payload: EnqueuedJobPayload,
  deps: ProductImportJobDeps = {},
): Promise<{
  status: "COMPLETED" | "COMPLETED_WITH_ERRORS" | "FAILED";
  totalItems: number;
  processedItems: number;
  successItems: number;
  failedItems: number;
  mode: "paginated" | "bulk";
  errors: string[];
}> {
  const db = deps.db ?? defaultDb;
  const bulkThreshold = deps.bulkThreshold ?? BULK_IMPORT_THRESHOLD;
  const errors: string[] = [];

  const shop = await db.shop.findUnique({
    where: { id: payload.shopId },
  });

  if (!shop) {
    throw new Error(`Shop not found for import job ${payload.jobId}`);
  }

  // Mark job as RUNNING
  await db.backgroundJob.updateMany({
    where: { id: payload.jobId, shopId: shop.id },
    data: {
      status: "RUNNING",
      startedAt: new Date(),
      errorSummary: null,
    },
  });

  let mode: "paginated" | "bulk" = "paginated";
  let totalItems = 0;
  let processedItems = 0;
  let successItems = 0;
  let failedItems = 0;
  const seenShopifyIds: string[] = [];

  try {
    const admin = deps.getAdminClient
      ? await deps.getAdminClient(shop.shopDomain)
      : (await unauthenticated.admin(shop.shopDomain)).admin;

    // Decide between paginated GraphQL and Bulk Operation based on catalog size
    try {
      const count = await fetchProductsCount(admin);
      totalItems = count;
      if (count > bulkThreshold) {
        mode = "bulk";
      }
    } catch (countErr) {
      errors.push(
        `Count check failed (falling back to paginated import): ${countErr instanceof Error ? countErr.message : String(countErr)}`,
      );
      mode = "paginated";
    }

    await db.backgroundJob.updateMany({
      where: { id: payload.jobId, shopId: shop.id },
      data: { totalItems },
    });

    let fetchedProducts: NormalizedShopifyProduct[] = [];

    if (mode === "bulk") {
      const bulkResult = await fetchAllProductsBulk(admin);
      fetchedProducts = bulkResult.products;
      errors.push(...bulkResult.errors);
    } else {
      const paginatedResult = await fetchAllProductsPaginated(admin);
      fetchedProducts = paginatedResult.products;
      errors.push(...paginatedResult.errors);
    }

    if (totalItems < fetchedProducts.length) {
      totalItems = fetchedProducts.length;
    }

    for (const product of fetchedProducts) {
      processedItems += 1;
      try {
        await upsertShopifyProduct(shop.id, product, db);
        seenShopifyIds.push(product.shopifyProductId);
        successItems += 1;
      } catch (err) {
        failedItems += 1;
        errors.push(
          `Product ${product.shopifyProductId}: ${err instanceof Error ? err.message : String(err)}`,
        );
      }

      // Periodically persist live progress (every item for small catalogs, every 10 for larger)
      if (processedItems % 10 === 0 || processedItems === totalItems) {
        await db.backgroundJob.updateMany({
          where: { id: payload.jobId, shopId: shop.id },
          data: {
            totalItems,
            processedItems,
            successItems,
            failedItems,
          },
        });
      }
    }

    // Soft-delete missing products only when fetch completed without partial page errors
    if (errors.length === 0) {
      await softDeleteMissingProducts(shop.id, seenShopifyIds, db);
    }

    const finalStatus =
      failedItems > 0 || errors.length > 0
        ? "COMPLETED_WITH_ERRORS"
        : "COMPLETED";

    const errorSummary =
      errors.length > 0 ? errors.slice(0, 10).join(" | ") : null;

    await db.backgroundJob.updateMany({
      where: { id: payload.jobId, shopId: shop.id },
      data: {
        status: finalStatus,
        totalItems,
        processedItems,
        successItems,
        failedItems,
        errorSummary,
        completedAt: new Date(),
      },
    });

    return {
      status: finalStatus,
      totalItems,
      processedItems,
      successItems,
      failedItems,
      mode,
      errors,
    };
  } catch (fatalErr) {
    const message =
      fatalErr instanceof Error ? fatalErr.message : String(fatalErr);
    errors.push(message);

    await db.backgroundJob.updateMany({
      where: { id: payload.jobId, shopId: shop.id },
      data: {
        status: "FAILED",
        totalItems,
        processedItems,
        successItems,
        failedItems,
        errorSummary: errors.slice(0, 10).join(" | "),
        completedAt: new Date(),
      },
    });

    return {
      status: "FAILED",
      totalItems,
      processedItems,
      successItems,
      failedItems,
      mode,
      errors,
    };
  }
}

let handlerRegistered = false;

export function registerProductImportHandler(): void {
  if (handlerRegistered) return;
  const queue = getJobQueue();
  queue.registerHandler("PRODUCT_IMPORT", async (payload) => {
    await runProductImportJob(payload);
  });
  handlerRegistered = true;
}

/**
 * Creates a BackgroundJob record scoped to `shopId` and enqueues a product import.
 * Idempotent guard: if an active import is already QUEUED or RUNNING for this shop,
 * returns that existing job instead of launching a duplicate.
 */
export async function enqueueProductImport(
  shopId: string,
  db: PrismaClient = defaultDb,
) {
  const existing = await db.backgroundJob.findFirst({
    where: {
      shopId,
      type: "PRODUCT_IMPORT",
      status: { in: ["QUEUED", "RUNNING"] },
    },
    orderBy: { createdAt: "desc" },
  });

  if (existing) {
    return { job: existing, alreadyRunning: true };
  }

  registerProductImportHandler();

  const job = await db.backgroundJob.create({
    data: {
      shopId,
      type: "PRODUCT_IMPORT",
      status: "QUEUED",
      payload: { shopId, triggeredAt: new Date().toISOString() },
    },
  });

  const queue = getJobQueue();
  const { queueJobId } = await queue.enqueue({
    jobId: job.id,
    shopId,
    type: "PRODUCT_IMPORT",
  });

  const updated = await db.backgroundJob.update({
    where: { id: job.id },
    data: { queueJobId },
  });

  return { job: updated, alreadyRunning: false };
}
