import { useEffect, useState } from "react";
import type {
  ActionFunctionArgs,
  HeadersFunction,
  LoaderFunctionArgs,
} from "react-router";
import { useFetcher, useLoaderData, useRevalidator } from "react-router";
import { requireShop } from "../services/auth.server";
import { createShopRepository } from "../services/shop-repository.server";
import { enqueueProductImport } from "../../jobs/product-import.job";
import { boundary } from "@shopify/shopify-app-react-router/server";

interface JobSnapshot {
  id: string;
  type: string;
  status: string;
  totalItems: number;
  processedItems: number;
  successItems: number;
  failedItems: number;
  errorSummary: string | null;
}

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { shop } = await requireShop(request);
  const repo = createShopRepository(shop.id);

  const [products, recentJobs] = await Promise.all([
    repo.products.list({ take: 100 }),
    repo.backgroundJobs.list({ type: "PRODUCT_IMPORT", take: 1 }),
  ]);

  const latestJob = recentJobs[0] ?? null;

  return {
    shopDomain: shop.shopDomain,
    products: products.map((p) => ({
      id: p.id,
      title: p.title,
      status: p.status,
      lastSyncedAt: p.lastSyncedAt ? p.lastSyncedAt.toISOString() : null,
    })),
    latestJob: latestJob
      ? {
          id: latestJob.id,
          type: latestJob.type,
          status: latestJob.status,
          totalItems: latestJob.totalItems,
          processedItems: latestJob.processedItems,
          successItems: latestJob.successItems,
          failedItems: latestJob.failedItems,
          errorSummary: latestJob.errorSummary,
        }
      : null,
  };
};

export const action = async ({ request }: ActionFunctionArgs) => {
  const { shop } = await requireShop(request);
  const { job, alreadyRunning } = await enqueueProductImport(shop.id);

  return {
    alreadyRunning,
    job: {
      id: job.id,
      type: job.type,
      status: job.status,
      totalItems: job.totalItems,
      processedItems: job.processedItems,
      successItems: job.successItems,
      failedItems: job.failedItems,
      errorSummary: job.errorSummary,
    },
  };
};

export default function Index() {
  const { products, latestJob } = useLoaderData<typeof loader>();
  const fetcher = useFetcher<typeof action>();
  const revalidator = useRevalidator();
  const [polledJob, setPolledJob] = useState<JobSnapshot | null>(null);

  const baseJob = fetcher.data?.job ?? latestJob;
  const activeJob =
    polledJob && baseJob && polledJob.id === baseJob.id ? polledJob : baseJob;
  const isSyncActive =
    activeJob?.status === "QUEUED" || activeJob?.status === "RUNNING";

  useEffect(() => {
    if (!activeJob?.id || !isSyncActive) return;

    const timer = setInterval(async () => {
      try {
        const res = await fetch(`/app/jobs/${activeJob.id}`);
        if (!res.ok) return;
        const data = (await res.json()) as JobSnapshot;
        setPolledJob(data);

        if (data.status !== "QUEUED" && data.status !== "RUNNING") {
          revalidator.revalidate();
        }
      } catch {
        // Ignore transient polling failures
      }
    }, 1500);

    return () => clearInterval(timer);
  }, [activeJob?.id, isSyncActive, revalidator]);

  const handleSync = () => {
    fetcher.submit({}, { method: "POST" });
  };

  return (
    <s-page heading="CatalogIQ">
      <s-button
        slot="primary-action"
        onClick={handleSync}
        {...(isSyncActive || fetcher.state !== "idle" ? { loading: true } : {})}
      >
        Sync Products
      </s-button>

      <s-section heading="Make Every Product Store-Ready">
        <s-paragraph>
          Phase 3 product import is active. Click <strong>Sync Products</strong>{" "}
          to import your catalog from Shopify into CatalogIQ using background
          jobs.
        </s-paragraph>

        {activeJob && (
          <s-box
            padding="base"
            borderWidth="base"
            borderRadius="base"
            background="subdued"
          >
            <s-paragraph>
              <strong>Latest Import Status:</strong> {activeJob.status} —{" "}
              {activeJob.processedItems} / {activeJob.totalItems || "?"}{" "}
              processed ({activeJob.successItems} succeeded,{" "}
              {activeJob.failedItems} failed)
            </s-paragraph>
            {activeJob.errorSummary && (
              <s-paragraph>
                <strong>Import Errors:</strong> {activeJob.errorSummary}
              </s-paragraph>
            )}
          </s-box>
        )}
      </s-section>

      <s-section heading={`Synced Products (${products.length})`}>
        {products.length === 0 ? (
          <s-paragraph>
            No products synced yet. Import your products in Shopify Admin (or
            upload <code>docs/test-products.csv</code>), then click{" "}
            <strong>Sync Products</strong>.
          </s-paragraph>
        ) : (
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse" }}>
              <thead>
                <tr style={{ textAlign: "left", borderBottom: "1px solid #ddd" }}>
                  <th style={{ padding: "8px" }}>Title</th>
                  <th style={{ padding: "8px" }}>Status</th>
                  <th style={{ padding: "8px" }}>Last Synced</th>
                </tr>
              </thead>
              <tbody>
                {products.map((product) => (
                  <tr
                    key={product.id}
                    style={{ borderBottom: "1px solid #eee" }}
                  >
                    <td style={{ padding: "8px" }}>{product.title}</td>
                    <td style={{ padding: "8px" }}>{product.status}</td>
                    <td style={{ padding: "8px" }}>
                      {product.lastSyncedAt
                        ? new Date(product.lastSyncedAt).toLocaleString()
                        : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </s-section>
    </s-page>
  );
}

export const headers: HeadersFunction = (headersArgs) => {
  return boundary.headers(headersArgs);
};
