import { useEffect, useRef, useState } from "react";
import type {
  ActionFunctionArgs,
  HeadersFunction,
  LoaderFunctionArgs,
} from "react-router";
import { useFetcher, useLoaderData, useRevalidator } from "react-router";
import { useAppBridge } from "@shopify/app-bridge-react";
import { boundary } from "@shopify/shopify-app-react-router/server";
import db from "../db.server";
import { requireShop } from "../services/auth.server";
import { getDashboardData } from "../services/dashboard.server";
import { getSuggestionTabCounts } from "../services/approval.server";
import { enqueueProductImport } from "../../jobs/product-import.job";
import { enqueueCatalogAudit } from "../../jobs/audit.job";
import {
  JobStatusBadge,
  PageHelpSection,
  formatJobType,
  formatScoreSummary,
} from "../components/ui";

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
  const [data, suggestionCounts] = await Promise.all([
    getDashboardData(shop.id),
    getSuggestionTabCounts(shop.id),
  ]);

  const activeJob =
    data.recentJobs.find(
      (j) => j.status === "QUEUED" || j.status === "RUNNING",
    ) ??
    data.recentJobs[0] ??
    null;

  const settings = (shop.settings ?? {}) as { checklistDismissed?: boolean };

  return {
    shopDomain: shop.shopDomain,
    catalogType: shop.catalogType,
    checklistDismissed: Boolean(settings.checklistDismissed),
    metrics: data.metrics,
    suggestionCounts,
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

  if (intent === "dismiss_checklist") {
    const existing = (shop.settings ?? {}) as Record<string, unknown>;
    await db.shop.update({
      where: { id: shop.id },
      data: { settings: { ...existing, checklistDismissed: true } },
    });
    return { ok: true, intent, message: "Setup checklist hidden." };
  }

  if (intent === "audit") {
    const { job, alreadyRunning } = await enqueueCatalogAudit(shop.id);
    return {
      ok: true,
      intent,
      message: alreadyRunning
        ? "A catalog scan is already running."
        : "Catalog scan started.",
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
      ? "A product import is already running."
      : "Product import started.",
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

function MetricCard({
  label,
  value,
  hint,
}: {
  label: string;
  value: string | number;
  hint?: string;
}) {
  return (
    <div
      style={{
        border: "1px solid #e1e3e5",
        borderRadius: "8px",
        padding: "14px 16px",
        background: "#ffffff",
      }}
    >
      <div style={{ fontSize: "12px", color: "#4b5563", marginBottom: "4px" }}>
        {label}
      </div>
      <div style={{ fontSize: "22px", fontWeight: 600, color: "#1a1a1a" }}>
        {value}
      </div>
      {hint && (
        <div style={{ fontSize: "12px", color: "#6b7280", marginTop: "2px" }}>
          {hint}
        </div>
      )}
    </div>
  );
}

export default function HomePage() {
  const {
    checklistDismissed,
    metrics,
    suggestionCounts,
    scanHistory,
    recentProducts,
    recentJobs,
    latestJob,
  } = useLoaderData<typeof loader>();
  const fetcher = useFetcher<typeof action>();
  const revalidator = useRevalidator();
  const shopify = useAppBridge();
  const [polledJob, setPolledJob] = useState<JobSnapshot | null>(null);
  const lastToastedJobRef = useRef<string | null>(null);

  const fetcherJob = (fetcher.data as { job?: JobSnapshot } | undefined)?.job;
  const baseJob = fetcherJob ?? latestJob;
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
          if (lastToastedJobRef.current !== data.id) {
            lastToastedJobRef.current = data.id;
            shopify.toast.show(
              data.status === "FAILED"
                ? `${formatJobType(data.type)} needs attention.`
                : `${formatJobType(data.type)} finished.`,
            );
          }
        }
      } catch {
        // Ignore transient polling failures
      }
    }, 1500);

    return () => clearInterval(timer);
  }, [activeJob?.id, isJobRunning, revalidator, shopify]);

  // Dynamic single primary action matching store state
  const nextStep =
    metrics.totalProducts === 0
      ? {
          heading: "Import your Shopify products",
          description:
            "Bring in your product titles, descriptions, photos, variants, and tags so we can check what needs attention.",
          label: "Import products",
          intent: "sync" as const,
          href: null,
        }
      : metrics.scannedProducts === 0
        ? {
            heading: "Run your first catalog scan",
            description: `You have ${metrics.totalProducts} products ready. Run a quick check to find missing details and inconsistencies.`,
            label: "Run first scan",
            intent: "audit" as const,
            href: null,
          }
        : suggestionCounts.approved > 0
          ? {
              heading: `${suggestionCounts.approved} approved change${suggestionCounts.approved === 1 ? "" : "s"} ready to apply`,
              description:
                "Review the before/after preview and push your approved updates to Shopify.",
              label: "Apply changes",
              intent: null,
              href: "/app/suggestions?tab=approved",
            }
          : suggestionCounts.pending > 0
            ? {
                heading: `${suggestionCounts.pending} suggestion${suggestionCounts.pending === 1 ? "" : "s"} waiting for your review`,
                description:
                  "Approve, edit, or reject each AI draft before anything changes in your store.",
                label: "Review suggestions",
                intent: null,
                href: "/app/suggestions?tab=pending",
              }
            : metrics.openIssues > 0
              ? {
                  heading: `${metrics.openIssues} issue${metrics.openIssues === 1 ? "" : "s"} found across ${metrics.productsWithIssues} product${metrics.productsWithIssues === 1 ? "" : "s"}`,
                  description:
                    "Start with the products that have the most missing details to get them store-ready faster.",
                  label: "Fix top issues",
                  intent: null,
                  href: "/app/products?filter=with_issues",
                }
              : {
                  heading: "Your catalog looks store-ready",
                  description:
                    "All scanned products have no open issues. Re-import or scan again after adding new items.",
                  label: "Scan again",
                  intent: "audit" as const,
                  href: null,
                };

  // 3-step setup checklist progress
  const step1Done = metrics.totalProducts > 0;
  const step2Done = metrics.scannedProducts > 0;
  const step3Done =
    suggestionCounts.approved > 0 ||
    suggestionCounts.applied > 0 ||
    suggestionCounts.rejected > 0;
  const completedSteps = [step1Done, step2Done, step3Done].filter(Boolean).length;
  const allStepsDone = completedSteps === 3;
  const showChecklist = !checklistDismissed;

  const progressPercent =
    activeJob && activeJob.totalItems > 0
      ? Math.min(
          100,
          Math.round((activeJob.processedItems / activeJob.totalItems) * 100),
        )
      : 0;

  return (
    <s-page heading="Home">
      {nextStep.href ? (
        <s-button slot="primary-action" href={nextStep.href}>
          {nextStep.label}
        </s-button>
      ) : (
        <s-button
          slot="primary-action"
          onClick={() =>
            fetcher.submit({ intent: nextStep.intent ?? "sync" }, { method: "POST" })
          }
          {...(isJobRunning || fetcher.state !== "idle" ? { loading: true } : {})}
        >
          {nextStep.label}
        </s-button>
      )}
      <s-button
        slot="secondary-actions"
        onClick={() =>
          fetcher.submit(
            { intent: metrics.totalProducts === 0 ? "sync" : "audit" },
            { method: "POST" },
          )
        }
        {...(isJobRunning || fetcher.state !== "idle" ? { disabled: true } : {})}
      >
        {metrics.totalProducts === 0 ? "Import products" : "Scan again"}
      </s-button>

      {/* Next Best Step Card */}
      <s-section heading="Next best step">
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            flexWrap: "wrap",
            gap: "12px",
            border: "1px solid #d1fae5",
            background: "#f0fdf4",
            borderRadius: "8px",
            padding: "16px",
          }}
        >
          <div style={{ maxWidth: "560px" }}>
            <div style={{ fontSize: "16px", fontWeight: 600, color: "#064e3b" }}>
              {nextStep.heading}
            </div>
            <p style={{ margin: "4px 0 0 0", fontSize: "13px", color: "#065f46" }}>
              {nextStep.description}
            </p>
          </div>
          {nextStep.href ? (
            <s-button variant="primary" href={nextStep.href}>
              {nextStep.label}
            </s-button>
          ) : (
            <s-button
              variant="primary"
              onClick={() =>
                fetcher.submit(
                  { intent: nextStep.intent ?? "sync" },
                  { method: "POST" },
                )
              }
              {...(isJobRunning ? { disabled: true } : {})}
            >
              {nextStep.label}
            </s-button>
          )}
        </div>
      </s-section>

      {/* Active Background Progress */}
      {isJobRunning && activeJob && (
        <s-section heading="Working in the background">
          <s-box padding="base" borderWidth="base" borderRadius="base" background="subdued">
            <div style={{ display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap" }}>
              <strong>{formatJobType(activeJob.type)}</strong>
              <JobStatusBadge status={activeJob.status} />
              <span style={{ fontSize: "13px", color: "#4b5563" }}>
                {activeJob.processedItems} of {activeJob.totalItems || "?"} done
              </span>
            </div>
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
            <p style={{ margin: "8px 0 0 0", fontSize: "12px", color: "#4b5563" }}>
              You can leave this page, we will keep working.
            </p>
          </s-box>
        </s-section>
      )}

      {/* 3-Step Setup Checklist */}
      {showChecklist && (
        <s-section heading={`Setup checklist (${completedSteps} of 3 complete)`}>
          <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
            {[
              { done: step1Done, label: "Import products from Shopify", href: null },
              { done: step2Done, label: "Scan catalog for missing details", href: null },
              {
                done: step3Done,
                label: "Review AI suggestions before anything goes live",
                href: "/app/suggestions",
              },
            ].map((item, idx) => (
              <div
                key={idx}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: "8px",
                  fontSize: "13px",
                  color: item.done ? "#065f46" : "#1f2937",
                }}
              >
                <s-icon
                  type={item.done ? "check-circle" : "info"}
                  tone={item.done ? "success" : "neutral"}
                  size="small"
                />
                <span style={{ textDecoration: item.done ? "line-through" : "none" }}>
                  {item.label}
                </span>
                {item.href && !item.done && (
                  <s-link href={item.href}>Go</s-link>
                )}
              </div>
            ))}
          </div>
          {allStepsDone && (
            <div style={{ marginTop: "10px" }}>
              <s-button
                variant="tertiary"
                onClick={() =>
                  fetcher.submit({ intent: "dismiss_checklist" }, { method: "POST" })
                }
              >
                Dismiss checklist
              </s-button>
            </div>
          )}
        </s-section>
      )}

      {/* Product Data Score & Counts */}
      <s-section heading="Product data score">
        <p style={{ fontSize: "13px", color: "#4b5563", margin: "0 0 12px 0" }}>
          A 0–100 score showing how complete your product details are based on
          CatalogIQ&apos;s quality checks (not a search ranking or sales guarantee).
        </p>
        {metrics.totalProducts === 0 ? (
          <s-box padding="base" borderWidth="base" borderRadius="base" background="subdued">
            <s-paragraph>
              No products imported yet. Click <strong>Import products</strong> above
              to get started.
            </s-paragraph>
          </s-box>
        ) : (
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(155px, 1fr))",
              gap: "12px",
            }}
          >
            <MetricCard
              label="Product data score"
              value={
                metrics.catalogScore !== null
                  ? `${metrics.catalogScore} / 100`
                  : "—"
              }
              hint={formatScoreSummary(metrics.catalogScore, metrics.openIssues).label}
            />
            <MetricCard label="Products imported" value={metrics.totalProducts} />
            <MetricCard label="Ready products" value={metrics.productsWithNoIssues} />
            <MetricCard label="Products with issues" value={metrics.productsWithIssues} />
            <MetricCard label="Open issues" value={metrics.openIssues} />
            <MetricCard label="Waiting for review" value={suggestionCounts.pending} />
          </div>
        )}
      </s-section>

      <s-section heading="Recently scanned products">
        {recentProducts.length === 0 ? (
          <s-paragraph>
            No scanned products yet. Import your products and run your first scan.
          </s-paragraph>
        ) : (
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse" }}>
              <thead>
                <tr style={{ textAlign: "left", borderBottom: "1px solid #ddd" }}>
                  <th style={{ padding: "8px" }}>Product</th>
                  <th style={{ padding: "8px" }}>Product data score</th>
                  <th style={{ padding: "8px" }}>Action</th>
                </tr>
              </thead>
              <tbody>
                {recentProducts.map((p) => {
                  const summary = formatScoreSummary(p.healthScore, p.openIssues);
                  return (
                    <tr key={p.id} style={{ borderBottom: "1px solid #eee" }}>
                      <td style={{ padding: "8px" }}>{p.title}</td>
                      <td style={{ padding: "8px", color: summary.bandColorVar, fontSize: "13px" }}>
                        {p.healthScore !== null ? `${p.healthScore} · ` : ""}
                        {summary.label} ({summary.detail})
                      </td>
                      <td style={{ padding: "8px" }}>
                        <s-link href={`/app/products/${p.id}`}>
                          {p.openIssues > 0 ? "Fix issues" : "View"}
                        </s-link>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </s-section>

      <s-section slot="aside" heading="Quick links">
        <s-unordered-list>
          <s-list-item>
            <s-link href="/app/products?filter=missing_descriptions">
              Missing descriptions
            </s-link>
          </s-list-item>
          <s-list-item>
            <s-link href="/app/products?filter=missing_seo">
              Missing search info
            </s-link>
          </s-list-item>
          <s-list-item>
            <s-link href="/app/products?filter=variant_inconsistencies">
              Size or color mismatches
            </s-link>
          </s-list-item>
          <s-list-item>
            <s-link href="/app/suggestions?tab=pending">
              Review AI drafts ({suggestionCounts.pending})
            </s-link>
          </s-list-item>
        </s-unordered-list>
      </s-section>

      <s-section slot="aside" heading="Recent activity">
        {recentJobs.length === 0 && scanHistory.length === 0 ? (
          <s-paragraph>No activity yet.</s-paragraph>
        ) : (
          <s-unordered-list>
            {recentJobs.slice(0, 5).map((j) => (
              <s-list-item key={j.id}>
                <span>{formatJobType(j.type)}</span>{" "}
                <JobStatusBadge status={j.status} />
              </s-list-item>
            ))}
          </s-unordered-list>
        )}
      </s-section>

      <PageHelpSection
        items={[
          "CatalogIQ never changes your live Shopify products without your approval.",
          "Fix issues one product at a time, or use Bulk Optimization for many products.",
          "Visit Settings anytime to check your plan usage or read the FAQ.",
        ]}
      />
    </s-page>
  );
}

export const headers: HeadersFunction = (headersArgs) => {
  return boundary.headers(headersArgs);
};
