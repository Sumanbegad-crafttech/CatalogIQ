/**
 * CatalogIQ Background Worker Entrypoint (`npm run worker`)
 *
 * Registers background job handlers on the configured queue backend.
 * In development without Redis/BullMQ, logs a clear warning and keeps
 * handlers registered for in-process execution.
 */
import { getJobQueue } from "../app/services/queue.server";
import { registerProductImportHandler } from "./product-import.job";
import { registerAuditJobHandler } from "./audit.job";
import { registerAiEnrichmentHandler } from "./ai-enrichment.job";
import { registerBulkUpdateHandler } from "./bulk-update.job";

function startWorker() {
  const queue = getJobQueue();
  registerProductImportHandler();
  registerAuditJobHandler();
  registerAiEnrichmentHandler();
  registerBulkUpdateHandler();
  console.log(
    `[CatalogIQ Worker] Ready (mode: ${queue.mode}). Registered handlers: PRODUCT_IMPORT, CATALOG_AUDIT, AI_ENRICHMENT, BULK_UPDATE`,
  );
}

startWorker();
