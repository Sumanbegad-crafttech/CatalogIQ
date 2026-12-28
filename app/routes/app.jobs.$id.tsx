import type { LoaderFunctionArgs } from "react-router";
import { requireShop } from "../services/auth.server";
import { createShopRepository } from "../services/shop-repository.server";

/**
 * Authenticated job status polling endpoint.
 * Strictly shop-scoped via `requireShop` — never leaks jobs across shops.
 */
export const loader = async ({ request, params }: LoaderFunctionArgs) => {
  const { shop } = await requireShop(request);
  const jobId = params.id;

  if (!jobId) {
    return Response.json({ error: "Missing job ID" }, { status: 400 });
  }

  const repo = createShopRepository(shop.id);
  const job = await repo.backgroundJobs.findById(jobId);

  if (!job) {
    return Response.json({ error: "Job not found" }, { status: 404 });
  }

  return Response.json({
    id: job.id,
    type: job.type,
    status: job.status,
    totalItems: job.totalItems,
    processedItems: job.processedItems,
    successItems: job.successItems,
    failedItems: job.failedItems,
    errorSummary: job.errorSummary,
    startedAt: job.startedAt,
    completedAt: job.completedAt,
    createdAt: job.createdAt,
  });
};
