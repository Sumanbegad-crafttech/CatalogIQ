import { useEffect, useState } from "react";
import type {
  ActionFunctionArgs,
  HeadersFunction,
  LoaderFunctionArgs,
} from "react-router";
import { useFetcher, useLoaderData, useRevalidator } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";
import db from "../db.server";
import { requireShop } from "../services/auth.server";
import { getDashboardData } from "../services/dashboard.server";
import { enqueueProductImport } from "../../jobs/product-import.job";
import { enqueueCatalogAudit } from "../../jobs/audit.job";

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
  const data = await getDashboardData(shop.id);

  const activeJob =
    data.recentJobs.find(
      (j) => j.status === "QUEUED" || j.status === "RUNNING",
    ) ??
    data.recentJobs[0] ??
    null;

  const showOnboarding =
    !shop.onboardingCompleted &&
    data.metrics.totalProducts === 0 &&
    data.scanHistory.length === 0;

  return {
    shopDomain: shop.shopDomain,
    catalogType: shop.catalogType,
    showOnboarding,
    metrics: data.metrics,
    scanHistory: data.scanHistory.map((s) => ({
      id: s.id,
      status: s.status,
      totalProducts: s.totalProducts,
      processedProducts: s.processedProducts,
      issuesFound: s.issuesFound,
      catalogScore: s.catalogScore,
      createdAt: s.createdAt.toISOString(),
    })),
    recentProducts: data.recentProducts.map((p) => ({
      id: p.id,
      title: p.title,
      healthScore: p.healthScore,
      openIssues: p._count.auditIssues,
      lastScannedAt: p.lastScannedAt ? p.lastScannedAt.toISOString() : null,
    })),
    recentJobs: data.recentJobs.map((j) => ({
      id: j.id,
      type: j.type,
      status: j.status,
      totalItems: j.totalItems,
      processedItems: j.processedItems,
      successItems: j.successItems,
      failedItems: j.failedItems,
      errorSummary: j.errorSummary,
      createdAt: j.createdAt.toISOString(),
    })),
    latestJob: activeJob
      ? {
          id: activeJob.id,
          type: activeJob.type,
          status: activeJob.status,
          totalItems: activeJob.totalItems,
          processedItems: activeJob.processedItems,
          successItems: activeJob.successItems,
          failedItems: activeJob.failedItems,
          errorSummary: activeJob.errorSummary,
        }
      : null,
  };
};

export const action = async ({ request }: ActionFunctionArgs) => {
  const { shop } = await requireShop(request);
  const formData = await request.formData();
  const intent = String(formData.get("intent") ?? "sync");

  if (intent === "start_onboarding") {
    const catalogType = String(formData.get("catalogType") ?? "fashion");
    await db.shop.update({
      where: { id: shop.id },
      data: {
        catalogType: catalogType || "fashion",
        onboardingCompleted: true,
      },
    });
    const { job } = await enqueueProductImport(shop.id);
    return {
      ok: true,
      intent,
      message: "First product import started. Run an audit once sync completes.",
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
  }

  if (intent === "audit") {
    const { job, alreadyRunning } = await enqueueCatalogAudit(shop.id);
    return {
      ok: true,
      intent,
      message: alreadyRunning
        ? "A catalog audit is already running."
        : "Catalog audit started in the background.",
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
  }

  const { job, alreadyRunning } = await enqueueProductImport(shop.id);
  return {
    ok: true,
    intent: "sync",
    message: alreadyRunning
      ? "A product sync is already running."
      : "Product sync started in the background.",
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

function MetricCard({ label, value }: { label: string; value: string | number }) {
  return (
    <div
      style={{
        border: "1px solid #e1e3e5",
        borderRadius: "8px",
        padding: "14px 16px",
        background: "#ffffff",
      }}
    >
      <div style={{ fontSize: "12px", color: "#616161", marginBottom: "4px" }}>
        {label}
      </div>
      <div style={{ fontSize: "22px", fontWeight: 600, color: "#1a1a1a" }}>
        {value}
      </div>
    </div>
  );
}

export default function DashboardPage() {
  const {
    showOnboarding,
    catalogType,
    metrics,
    scanHistory,
    recentProducts,
    recentJobs,
    latestJob,
  } = useLoaderData<typeof loader>();
  const fetcher = useFetcher<typeof action>();
  const revalidator = useRevalidator();
  const [polledJob, setPolledJob] = useState<JobSnapshot | null>(null);
  const [selectedCatalogType, setSelectedCatalogType] = useState(catalogType);

  const baseJob = fetcher.data?.job ?? latestJob;
  const activeJob =
    polledJob && baseJob && polledJob.id === baseJob.id ? polledJob : baseJob;
  const isJobRunning =
    activeJob?.status === "QUEUED" || activeJob?.status === "RUNNING";

  useEffect(() => {
    if (!activeJob?.id || !isJobRunning) return;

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
  }, [activeJob?.id, isJobRunning, revalidator]);

  const progressPercent =
    activeJob && activeJob.totalItems > 0
      ? Math.min(
          100,
          Math.round((activeJob.processedItems / activeJob.totalItems) * 100),
        )
      : 0;

  return (
    <s-page heading="CatalogIQ Dashboard">
      <s-button
        slot="primary-action"
        onClick={() => fetcher.submit({ intent: "audit" }, { method: "POST" })}
        {...(isJobRunning || fetcher.state !== "idle" ? { loading: true } : {})}
      >
        Run Audit
      </s-button>
      <s-button
        slot="secondary-actions"
        onClick={() => fetcher.submit({ intent: "sync" }, { method: "POST" })}
        {...(isJobRunning || fetcher.state !== "idle" ? { disabled: true } : {})}
      >
        Sync Products
      </s-button>

      {showOnboarding && (
        <s-section heading="Welcome to CatalogIQ — Make Every Product Store-Ready">
          <s-paragraph>
            CatalogIQ audits your Shopify catalog with deterministic quality
            rules to spot missing descriptions, incomplete attributes,
            inconsistent variants, tag formatting issues, and missing SEO
            metadata.
          </s-paragraph>
          <s-paragraph>
            <strong>Safety first:</strong> Any AI suggestions added in later
            steps are always saved for your review and are never written to
            Shopify without your explicit approval.
          </s-paragraph>
          <div style={{ marginTop: "12px", display: "flex", gap: "12px", alignItems: "center", flexWrap: "wrap" }}>
            <label htmlFor="catalog-type-select" style={{ fontSize: "13px", fontWeight: 500 }}>
              Initial catalog type:
            </label>
            <select
              id="catalog-type-select"
              value={selectedCatalogType}
              onChange={(e) => setSelectedCatalogType(e.target.value)}
              style={{
                padding: "6px 10px",
                borderRadius: "6px",
                border: "1px solid #c9cccf",
              }}
            >
              <option value="fashion">Fashion &amp; Apparel (default)</option>
              <option value="general">General Catalog</option>
            </select>
            <s-button
              variant="primary"
              onClick={() =>
                fetcher.submit(
                  { intent: "start_onboarding", catalogType: selectedCatalogType },
                  { method: "POST" },
                )
              }
            >
              Start first scan
            </s-button>
          </div>
        </s-section>
      )}

      {activeJob && (
        <s-section heading="Background Job Progress">
          <s-box
            padding="base"
            borderWidth="base"
            borderRadius="base"
            background="subdued"
          >
            <s-paragraph>
              <strong>{activeJob.type}</strong> — {activeJob.status} (
              {activeJob.processedItems} / {activeJob.totalItems || "?"} processed
              {activeJob.failedItems > 0 ? `, ${activeJob.failedItems} failed` : ""}
              )
            </s-paragraph>
            {isJobRunning && (
              <div
                style={{
                  height: "8px",
                  width: "100%",
                  background: "#e1e3e5",
                  borderRadius: "4px",
                  overflow: "hidden",
                  marginTop: "8px",
                }}
              >
                <div
                  style={{
                    height: "100%",
                    width: `${progressPercent}%`,
                    background: "#008060",
                    transition: "width 0.3s ease",
                  }}
                />
              </div>
            )}
            {activeJob.errorSummary && (
              <s-paragraph>
                <strong>Error details:</strong> {activeJob.errorSummary}
              </s-paragraph>
            )}
          </s-box>
        </s-section>
      )}

      <s-section heading="Catalog Health Overview">
        {metrics.totalProducts === 0 ? (
          <s-paragraph>
            No products have been imported yet. Click{" "}
            <strong>Sync Products</strong> to import your Shopify catalog.
          </s-paragraph>
        ) : (
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))",
              gap: "12px",
            }}
          >
            <MetricCard label="Total Products" value={metrics.totalProducts} />
            <MetricCard label="Products Scanned" value={metrics.scannedProducts} />
            <MetricCard
              label="No Issues Detected"
              value={metrics.productsWithNoIssues}
            />
            <MetricCard
              label="Products With Issues"
              value={metrics.productsWithIssues}
            />
            <MetricCard label="Open Issues" value={metrics.openIssues} />
            <MetricCard
              label="Catalog Health Score"
              value={
                metrics.catalogScore !== null
                  ? `${metrics.catalogScore} / 100`
                  : "Not scanned"
              }
            />
          </div>
        )}
        <p style={{ fontSize: "12px", color: "#616161", marginTop: "10px" }}>
          The Catalog Health Score reflects only CatalogIQ&apos;s documented
          data-quality rules. It does not guarantee search ranking or sales
          results.
        </p>
      </s-section>

      <s-section heading="Recently Scanned Products">
        {recentProducts.length === 0 ? (
          <s-paragraph>
            No scanned products yet. Sync your products and click{" "}
            <strong>Run Audit</strong> to generate your first report.
          </s-paragraph>
        ) : (
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse" }}>
              <thead>
                <tr style={{ textAlign: "left", borderBottom: "1px solid #ddd" }}>
                  <th style={{ padding: "8px" }}>Product</th>
                  <th style={{ padding: "8px" }}>Score</th>
                  <th style={{ padding: "8px" }}>Open Issues</th>
                  <th style={{ padding: "8px" }}>Last Scanned</th>
                </tr>
              </thead>
              <tbody>
                {recentProducts.map((p) => (
                  <tr key={p.id} style={{ borderBottom: "1px solid #eee" }}>
                    <td style={{ padding: "8px" }}>
                      <s-link href={`/app/products/${p.id}`}>{p.title}</s-link>
                    </td>
                    <td style={{ padding: "8px" }}>
                      {p.healthScore !== null ? `${p.healthScore}` : "—"}
                    </td>
                    <td style={{ padding: "8px" }}>{p.openIssues}</td>
                    <td style={{ padding: "8px" }}>
                      {p.lastScannedAt
                        ? new Date(p.lastScannedAt).toLocaleString()
                        : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </s-section>

      <s-section heading="Scan History">
        {scanHistory.length === 0 ? (
          <s-paragraph>No audit scans recorded yet.</s-paragraph>
        ) : (
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse" }}>
              <thead>
                <tr style={{ textAlign: "left", borderBottom: "1px solid #ddd" }}>
                  <th style={{ padding: "8px" }}>Date</th>
                  <th style={{ padding: "8px" }}>Status</th>
                  <th style={{ padding: "8px" }}>Processed</th>
                  <th style={{ padding: "8px" }}>Issues Found</th>
                  <th style={{ padding: "8px" }}>Catalog Score</th>
                </tr>
              </thead>
              <tbody>
                {scanHistory.map((scan) => (
                  <tr key={scan.id} style={{ borderBottom: "1px solid #eee" }}>
                    <td style={{ padding: "8px" }}>
                      {new Date(scan.createdAt).toLocaleString()}
                    </td>
                    <td style={{ padding: "8px" }}>{scan.status}</td>
                    <td style={{ padding: "8px" }}>
                      {scan.processedProducts} / {scan.totalProducts}
                    </td>
                    <td style={{ padding: "8px" }}>{scan.issuesFound}</td>
                    <td style={{ padding: "8px" }}>
                      {scan.catalogScore !== null ? `${scan.catalogScore}` : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </s-section>

      <s-section slot="aside" heading="Quick Actions">
        <s-unordered-list>
          <s-list-item>
            <s-link href="/app/products">View Products / Audit</s-link>
          </s-list-item>
          <s-list-item>
            <s-link href="/app/products?filter=missing_descriptions">
              Missing descriptions
            </s-link>
          </s-list-item>
          <s-list-item>
            <s-link href="/app/products?filter=missing_seo">
              Missing SEO metadata
            </s-link>
          </s-list-item>
          <s-list-item>
            <s-link href="/app/products?filter=variant_inconsistencies">
              Variant inconsistencies
            </s-link>
          </s-list-item>
        </s-unordered-list>
      </s-section>

      <s-section slot="aside" heading="Recent Activity">
        {recentJobs.length === 0 ? (
          <s-paragraph>No background jobs yet.</s-paragraph>
        ) : (
          <s-unordered-list>
            {recentJobs.slice(0, 5).map((j) => (
              <s-list-item key={j.id}>
                <strong>{j.type}</strong>: {j.status} ({j.processedItems}/
                {j.totalItems || "?"})
              </s-list-item>
            ))}
          </s-unordered-list>
        )}
      </s-section>
    </s-page>
  );
}

export const headers: HeadersFunction = (headersArgs) => {
  return boundary.headers(headersArgs);
};
