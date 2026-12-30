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
  EmptyState,
  JobStatusBadge,
  PageHelpSection,
  ScoreGauge,
  StatTile,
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
            gap: "var(--ciq-space-4)",
            borderLeft: "3px solid var(--ciq-accent)",
            paddingLeft: "var(--ciq-space-4)",
          }}
        >
          <div style={{ maxWidth: "560px" }}>
            <div
              style={{
                fontSize: "var(--ciq-text-lg)",
                fontWeight: 600,
                color: "var(--ciq-text)",
              }}
            >
              {nextStep.heading}
            </div>
            <p
              style={{
                margin: "var(--ciq-space-1) 0 0 0",
                fontSize: "var(--ciq-text-sm)",
                color: "var(--ciq-text-secondary)",
              }}
            >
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
          <div>
            <div
              style={{
                display: "flex",
                gap: "var(--ciq-space-2)",
                alignItems: "center",
                flexWrap: "wrap",
              }}
            >
              <strong>{formatJobType(activeJob.type)}</strong>
              <JobStatusBadge status={activeJob.status} />
              <span
                style={{
                  fontSize: "var(--ciq-text-sm)",
                  color: "var(--ciq-text-secondary)",
                }}
              >
                {activeJob.processedItems} of {activeJob.totalItems || "?"} done
              </span>
            </div>
            <div className="ciq-progress-track">
              <div
                className="ciq-progress-fill"
                style={{ width: `${progressPercent}%` }}
              />
            </div>
            <p
              style={{
                margin: "var(--ciq-space-2) 0 0 0",
                fontSize: "var(--ciq-text-xs)",
                color: "var(--ciq-text-muted)",
              }}
            >
              You can leave this page, we will keep working.
            </p>
          </div>
        </s-section>
      )}

      {/* 3-Step Setup Checklist */}
      {showChecklist && (
        <s-section heading={`Setup checklist (${completedSteps} of 3 complete)`}>
          <div className="ciq-divider-list">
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
                className="ciq-compact-row"
                style={{
                  justifyContent: "flex-start",
                  color: item.done ? "var(--ciq-success)" : "var(--ciq-text)",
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
            <div style={{ marginTop: "var(--ciq-space-3)" }}>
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
        <p
          style={{
            fontSize: "var(--ciq-text-sm)",
            color: "var(--ciq-text-muted)",
            margin: "0 0 var(--ciq-space-4) 0",
          }}
        >
          A 0–100 score showing how complete your product details are based on
          CatalogIQ&apos;s quality checks (not a search ranking or sales guarantee).
        </p>
        {metrics.totalProducts === 0 ? (
          <EmptyState
            icon="info"
            message="No products imported yet. Click Import products to bring in your Shopify catalog and start checking for missing details."
            actionLabel="Import products"
            onAction={() => fetcher.submit({ intent: "sync" }, { method: "POST" })}
          />
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: "var(--ciq-space-4)" }}>
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                flexWrap: "wrap",
                gap: "var(--ciq-space-4)",
                paddingBottom: "var(--ciq-space-3)",
                borderBottom: "1px solid var(--ciq-border)",
              }}
            >
              <ScoreGauge
                score={metrics.catalogScore}
                openIssueCount={metrics.openIssues}
                size={84}
                helpHref="/app/reports"
                label="Catalog product data score"
              />
              <div style={{ fontSize: "var(--ciq-text-sm)", color: "var(--ciq-text-secondary)" }}>
                <strong>{metrics.productsWithNoIssues}</strong> of{" "}
                <strong>{metrics.totalProducts}</strong> products store-ready
              </div>
            </div>
            <div className="ciq-stat-grid--4">
              <StatTile label="Products imported" value={metrics.totalProducts} />
              <StatTile label="Products with issues" value={metrics.productsWithIssues} />
              <StatTile label="Open issues" value={metrics.openIssues} />
              <StatTile label="Waiting for review" value={suggestionCounts.pending} />
            </div>
          </div>
        )}
      </s-section>

      <s-section heading="Recently scanned products">
        {recentProducts.length === 0 ? (
          <EmptyState
            icon="info"
            message="No scanned products yet. Import your products and run your first scan."
          />
        ) : (
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse" }}>
              <thead>
                <tr
                  style={{
                    textAlign: "left",
                    borderBottom: "1px solid var(--ciq-border)",
                    fontSize: "var(--ciq-text-xs)",
                    color: "var(--ciq-text-muted)",
                  }}
                >
                  <th style={{ padding: "var(--ciq-space-2) var(--ciq-space-3) var(--ciq-space-2) 0", fontWeight: 600 }}>
                    Product
                  </th>
                  <th style={{ padding: "var(--ciq-space-2) var(--ciq-space-3)", fontWeight: 600 }}>
                    Product data score
                  </th>
                  <th style={{ padding: "var(--ciq-space-2) 0 var(--ciq-space-2) var(--ciq-space-3)", fontWeight: 600 }}>
                    Action
                  </th>
                </tr>
              </thead>
              <tbody>
                {recentProducts.map((p, idx) => {
                  const summary = formatScoreSummary(p.healthScore, p.openIssues);
                  return (
                    <tr
                      key={p.id}
                      style={{
                        borderBottom:
                          idx === recentProducts.length - 1
                            ? "none"
                            : "1px solid var(--ciq-border)",
                      }}
                    >
                      <td
                        style={{
                          padding: "var(--ciq-space-3) var(--ciq-space-3) var(--ciq-space-3) 0",
                          color: "var(--ciq-text)",
                          fontWeight: 500,
                        }}
                      >
                        {p.title}
                      </td>
                      <td
                        style={{
                          padding: "var(--ciq-space-3)",
                          color: summary.bandColorVar,
                          fontSize: "var(--ciq-text-sm)",
                        }}
                      >
                        {p.healthScore !== null ? `${p.healthScore} · ` : ""}
                        {summary.label} ({summary.detail})
                      </td>
                      <td style={{ padding: "var(--ciq-space-3) 0 var(--ciq-space-3) var(--ciq-space-3)" }}>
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
        <div className="ciq-compact-list">
          <div className="ciq-compact-row">
            <s-link href="/app/products?filter=missing_descriptions">
              Missing descriptions
            </s-link>
          </div>
          <div className="ciq-compact-row">
            <s-link href="/app/products?filter=missing_seo">
              Missing search info
            </s-link>
          </div>
          <div className="ciq-compact-row">
            <s-link href="/app/products?filter=variant_inconsistencies">
              Size or color mismatches
            </s-link>
          </div>
          <div className="ciq-compact-row">
            <s-link href="/app/suggestions?tab=pending">
              Review AI drafts ({suggestionCounts.pending})
            </s-link>
          </div>
        </div>
      </s-section>

      <s-section slot="aside" heading="Recent activity">
        {recentJobs.length === 0 && scanHistory.length === 0 ? (
          <p style={{ margin: 0, fontSize: "var(--ciq-text-sm)", color: "var(--ciq-text-muted)" }}>
            No activity yet.
          </p>
        ) : (
          <div className="ciq-compact-list">
            {recentJobs.slice(0, 5).map((j) => (
              <div key={j.id} className="ciq-compact-row">
                <span>{formatJobType(j.type)}</span>
                <JobStatusBadge status={j.status} />
              </div>
            ))}
          </div>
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
