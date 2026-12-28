/**
 * CatalogIQ Background Worker Entrypoint (`npm run worker`)
 *
 * Registers background job handlers on the configured queue backend.
 * In development without Redis/BullMQ, logs a clear warning and keeps
 * handlers registered for in-process execution.
 */
import { getJobQueue } from "../app/services/queue.server";
import { registerProductImportHandler } from "./product-import.job";

function startWorker() {
  const queue = getJobQueue();
  registerProductImportHandler();
  console.log(
    `[CatalogIQ Worker] Ready (mode: ${queue.mode}). Registered handlers: PRODUCT_IMPORT`,
  );
}

startWorker();
