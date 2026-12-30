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
import {
  DEFAULT_ENRICHABLE_FIELDS,
  type EnrichableField,
} from "../schemas/ai-enrichment.schema";
import { enqueueAiEnrichment } from "../../jobs/ai-enrichment.job";
import { enqueueBulkUpdate } from "../../jobs/bulk-update.job";
import {
  ConfirmModal,
  EmptyState,
  JobStatusBadge,
  PageHelpSection,
  UpdateStatusBadge,
  formatFieldLabel,
  formatJobType,
} from "../components/ui";
import { SuggestionStatusBadge } from "../components/SuggestionStatusBadge";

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

const PAGE_SIZE = 15;

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { shop } = await requireShop(request);
  const url = new URL(request.url);
  const preselectedFieldsParam = url.searchParams.get("fields") ?? "";
  const preselectedFields = preselectedFieldsParam
    .split(",")
    .map((f) => f.trim())
    .filter((f): f is EnrichableField =>
      DEFAULT_ENRICHABLE_FIELDS.includes(f as EnrichableField),
    );

  const [products, approvedSuggestions, recentHistory, recentJobs] =
    await Promise.all([
      db.product.findMany({
        where: { shopId: shop.id, deletedAt: null },
        orderBy: [{ healthScore: "asc" }, { title: "asc" }],
        take: 200,
        include: {
          _count: {
            select: { auditIssues: { where: { status: "OPEN" } } },
          },
        },
      }),
      db.aiSuggestion.findMany({
        where: {
          shopId: shop.id,
          status: { in: ["APPROVED", "EDITED_APPROVED"] },
        },
        include: {
          product: { select: { id: true, title: true } },
          approvalRecords: { orderBy: { decidedAt: "desc" }, take: 1 },
        },
        orderBy: { reviewedAt: "desc" },
        take: 200,
      }),
      db.updateHistory.findMany({
        where: { shopId: shop.id },
        include: {
          product: { select: { id: true, title: true } },
        },
        orderBy: { createdAt: "desc" },
        take: 30,
      }),
      db.backgroundJob.findMany({
        where: {
          shopId: shop.id,
          type: { in: ["AI_ENRICHMENT", "BULK_UPDATE"] },
        },
        orderBy: { createdAt: "desc" },
        take: 1,
      }),
    ]);

  return {
    initialFields:
      preselectedFields.length > 0
        ? preselectedFields
        : (["title", "description", "seoTitle", "seoDescription", "tags"] as EnrichableField[]),
    products: products.map((p) => ({
      id: p.id,
      title: p.title,
      healthScore: p.healthScore,
      openIssues: p._count.auditIssues,
    })),
    approvedSuggestions: approvedSuggestions.map((s) => ({
      id: s.id,
      productId: s.product.id,
      productTitle: s.product.title,
      fieldKey: s.fieldKey,
      originalValue: s.originalValue,
      status: s.status,
      finalValue: s.approvalRecords[0]?.editedValue ?? s.suggestedValue,
    })),
    recentHistory: recentHistory.map((h) => ({
      id: h.id,
      productTitle: h.product.title,
      fieldKey: h.fieldKey,
      status: h.status,
      errorMessage: h.errorMessage,
      createdAt: h.createdAt.toISOString(),
    })),
    latestJob: recentJobs[0]
      ? {
          id: recentJobs[0].id,
          type: recentJobs[0].type,
          status: recentJobs[0].status,
          totalItems: recentJobs[0].totalItems,
          processedItems: recentJobs[0].processedItems,
          successItems: recentJobs[0].successItems,
          failedItems: recentJobs[0].failedItems,
          errorSummary: recentJobs[0].errorSummary,
        }
      : null,
  };
};

export const action = async ({ request }: ActionFunctionArgs) => {
  const { shop } = await requireShop(request);
  const formData = await request.formData();
  const intent = String(formData.get("intent") ?? "");

  if (intent === "bulk_generate") {
    const productIds = formData.getAll("productIds").map(String).filter(Boolean);
    const fields = formData
      .getAll("fields")
      .map(String)
      .filter(Boolean) as EnrichableField[];

    if (productIds.length === 0) {
      return { ok: false, error: "Select at least one product to enrich." };
    }
    if (fields.length === 0) {
      return { ok: false, error: "Select at least one field to improve." };
    }

    const { job } = await enqueueAiEnrichment(shop.id, productIds, fields);
    return {
      ok: true,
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

  if (intent === "bulk_apply") {
    const suggestionIds = formData
      .getAll("suggestionIds")
      .map(String)
      .filter(Boolean);

    if (suggestionIds.length === 0) {
      return {
        ok: false,
        error: "Select at least one approved change to apply.",
      };
    }

    const { job } = await enqueueBulkUpdate(shop.id, suggestionIds);
    return {
      ok: true,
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

  return { ok: false, error: "Unknown bulk action." };
};

export default function BulkOptimizationPage() {
  const {
    initialFields,
    products,
    approvedSuggestions,
    recentHistory,
    latestJob,
  } = useLoaderData<typeof loader>();
  const fetcher = useFetcher<typeof action>();
  const revalidator = useRevalidator();
  const shopify = useAppBridge();

  const [selectedProducts, setSelectedProducts] = useState<string[]>([]);
  const [selectedFields, setSelectedFields] =
    useState<EnrichableField[]>(initialFields);
  const [selectedSuggestions, setSelectedSuggestions] = useState<string[]>([]);
  const [productPage, setProductPage] = useState(1);
  const [suggestionPage, setSuggestionPage] = useState(1);
  const [confirmApplyOpen, setConfirmApplyOpen] = useState(false);
  const [dismissedJobId, setDismissedJobId] = useState<string | null>(null);
  const [polledJob, setPolledJob] = useState<JobSnapshot | null>(null);
  const lastToastedRef = useRef<string | null>(null);

  const actionData = fetcher.data as
    | { ok?: boolean; error?: string; job?: JobSnapshot }
    | undefined;
  const baseJob = actionData?.job ?? latestJob;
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
          if (lastToastedRef.current !== data.id) {
            lastToastedRef.current = data.id;
            shopify.toast.show(`${formatJobType(data.type)} finished.`);
          }
        }
      } catch {
        // Ignore transient polling failures
      }
    }, 1500);
    return () => clearInterval(timer);
  }, [activeJob?.id, isJobRunning, revalidator, shopify]);

  const productTotalPages = Math.max(1, Math.ceil(products.length / PAGE_SIZE));
  const pagedProducts = products.slice(
    (productPage - 1) * PAGE_SIZE,
    productPage * PAGE_SIZE,
  );

  const suggestionTotalPages = Math.max(
    1,
    Math.ceil(approvedSuggestions.length / PAGE_SIZE),
  );
  const pagedSuggestions = approvedSuggestions.slice(
    (suggestionPage - 1) * PAGE_SIZE,
    suggestionPage * PAGE_SIZE,
  );

  const toggleProduct = (id: string) =>
    setSelectedProducts((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );

  const toggleField = (field: EnrichableField) =>
    setSelectedFields((prev) =>
      prev.includes(field) ? prev.filter((x) => x !== field) : [...prev, field],
    );

  const toggleSuggestion = (id: string) =>
    setSelectedSuggestions((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );

  const submitBulkGenerate = () => {
    const fd = new FormData();
    fd.set("intent", "bulk_generate");
    for (const id of selectedProducts) fd.append("productIds", id);
    for (const f of selectedFields) fd.append("fields", f);
    fetcher.submit(fd, { method: "POST" });
  };

  const confirmBulkApply = () => {
    setConfirmApplyOpen(false);
    const fd = new FormData();
    fd.set("intent", "bulk_apply");
    for (const id of selectedSuggestions) fd.append("suggestionIds", id);
    fetcher.submit(fd, { method: "POST" });
    setSelectedSuggestions([]);
  };

  const selectedItemsForConfirm = approvedSuggestions.filter((s) =>
    selectedSuggestions.includes(s.id),
  );
  const affectedProductsCount = new Set(
    selectedItemsForConfirm.map((i) => i.productId),
  ).size;

  return (
    <s-page heading="Bulk Optimization">
      {confirmApplyOpen && (
        <ConfirmModal
          title="Confirm bulk Shopify update"
          description={`You are about to update ${selectedItemsForConfirm.length} field(s) across ${affectedProductsCount} product(s) in your Shopify store.`}
          confirmLabel="Confirm & Apply"
          onConfirm={confirmBulkApply}
          onCancel={() => setConfirmApplyOpen(false)}
        >
          <div style={{ display: "flex", flexDirection: "column", gap: "var(--ciq-space-2)" }}>
            {selectedItemsForConfirm.slice(0, 6).map((item) => (
              <div
                key={item.id}
                className="ciq-card ciq-card--subdued"
                style={{ padding: "var(--ciq-space-2) var(--ciq-space-3)", fontSize: "var(--ciq-text-xs)" }}
              >
                <strong style={{ color: "var(--ciq-text)" }}>
                  {item.productTitle}
                </strong>{" "}
                · {formatFieldLabel(item.fieldKey)}
                <div style={{ color: "var(--ciq-text-muted)" }}>
                  Before: {item.originalValue?.slice(0, 100) || "— (Empty)"}
                </div>
                <div style={{ color: "var(--ciq-success)" }}>
                  After: {item.finalValue.slice(0, 100)}
                </div>
              </div>
            ))}
            {selectedItemsForConfirm.length > 6 && (
              <div style={{ fontSize: "var(--ciq-text-xs)", color: "var(--ciq-text-muted)" }}>
                ...and {selectedItemsForConfirm.length - 6} more approved item(s).
              </div>
            )}
          </div>
        </ConfirmModal>
      )}

      {actionData?.error && (
        <s-section>
          <div
            style={{
              background: "var(--ciq-critical-bg)",
              color: "var(--ciq-critical)",
              borderRadius: "var(--ciq-radius-sm)",
              padding: "var(--ciq-space-3)",
              fontSize: "var(--ciq-text-sm)",
            }}
          >
            {actionData.error}
          </div>
        </s-section>
      )}

      {activeJob && (isJobRunning || dismissedJobId !== activeJob.id) && (
        <s-section>
          {isJobRunning ? (
            <div>
              <div style={{ display: "flex", gap: "var(--ciq-space-2)", alignItems: "center", flexWrap: "wrap" }}>
                <strong style={{ color: "var(--ciq-text)" }}>{formatJobType(activeJob.type)}</strong>
                <JobStatusBadge status={activeJob.status} />
                <span style={{ fontSize: "var(--ciq-text-sm)", color: "var(--ciq-text-secondary)" }}>
                  {activeJob.processedItems} of {activeJob.totalItems || "?"} done (
                  {activeJob.successItems} succeeded, {activeJob.failedItems} failed)
                </span>
              </div>
              <p style={{ margin: "var(--ciq-space-2) 0 0 0", fontSize: "var(--ciq-text-xs)", color: "var(--ciq-text-muted)" }}>
                You can leave this page, we will keep working.
              </p>
            </div>
          ) : (
            <div className="ciq-dismiss-banner">
              <div style={{ display: "flex", gap: "var(--ciq-space-2)", alignItems: "center", flexWrap: "wrap" }}>
                <strong>{formatJobType(activeJob.type)}</strong>
                <JobStatusBadge status={activeJob.status} />
                <span style={{ fontSize: "var(--ciq-text-xs)", color: "var(--ciq-text-secondary)" }}>
                  {activeJob.successItems} succeeded, {activeJob.failedItems} failed
                </span>
                {activeJob.errorSummary && (
                  <span style={{ fontSize: "var(--ciq-text-xs)", color: "var(--ciq-critical)" }}>
                    — {activeJob.errorSummary}
                  </span>
                )}
              </div>
              <s-button
                variant="tertiary"
                onClick={() => setDismissedJobId(activeJob.id)}
              >
                Dismiss
              </s-button>
            </div>
          )}
        </s-section>
      )}

      <s-section heading="Step 1 — Draft suggestions for many products">
        <p style={{ fontSize: "var(--ciq-text-sm)", color: "var(--ciq-text-secondary)", margin: "0 0 var(--ciq-space-3) 0" }}>
          Estimated usage: <strong>{selectedProducts.length}</strong> product(s) ×{" "}
          <strong>{selectedFields.length}</strong> field(s). All drafts go to{" "}
          <s-link href="/app/suggestions?tab=pending">AI Suggestions</s-link> for
          your review before anything changes.
        </p>

        <div style={{ display: "flex", gap: "var(--ciq-space-3)", flexWrap: "wrap", marginBottom: "var(--ciq-space-3)" }}>
          {DEFAULT_ENRICHABLE_FIELDS.map((field) => (
            <label
              key={field}
              style={{
                fontSize: "var(--ciq-text-sm)",
                color: "var(--ciq-text)",
                display: "flex",
                gap: "var(--ciq-space-1)",
                alignItems: "center",
              }}
            >
              <input
                type="checkbox"
                checked={selectedFields.includes(field)}
                onChange={() => toggleField(field)}
              />
              {formatFieldLabel(field)}
            </label>
          ))}
        </div>

        <div className="ciq-divider-list" style={{ marginBottom: "var(--ciq-space-3)" }}>
          {pagedProducts.length === 0 ? (
            <EmptyState
              icon="info"
              message="No products imported yet. Import your catalog from Home first."
              actionLabel="Go to Home"
              actionHref="/app"
            />
          ) : (
            pagedProducts.map((p) => (
              <label
                key={p.id}
                className="ciq-compact-row"
                style={{ justifyContent: "flex-start", cursor: "pointer" }}
              >
                <input
                  type="checkbox"
                  checked={selectedProducts.includes(p.id)}
                  onChange={() => toggleProduct(p.id)}
                />
                <span>
                  {p.title}{" "}
                  <span style={{ color: "var(--ciq-text-muted)", fontSize: "var(--ciq-text-xs)" }}>
                    (Score: {p.healthScore ?? "—"}, {p.openIssues} open issues)
                  </span>
                </span>
              </label>
            ))
          )}
        </div>

        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "var(--ciq-space-3)" }}>
          <s-button
            onClick={submitBulkGenerate}
            {...(selectedProducts.length === 0 || isJobRunning
              ? { disabled: true }
              : {})}
          >
            Generate suggestions for {selectedProducts.length} product(s)
          </s-button>
          {productTotalPages > 1 && (
            <div style={{ display: "flex", gap: "var(--ciq-space-2)", alignItems: "center", fontSize: "var(--ciq-text-xs)", color: "var(--ciq-text-secondary)" }}>
              <s-button onClick={() => setProductPage((p) => Math.max(1, p - 1))} {...(productPage <= 1 ? { disabled: true } : {})}>
                Previous
              </s-button>
              <span>Page {productPage} of {productTotalPages}</span>
              <s-button onClick={() => setProductPage((p) => Math.min(productTotalPages, p + 1))} {...(productPage >= productTotalPages ? { disabled: true } : {})}>
                Next
              </s-button>
            </div>
          )}
        </div>
      </s-section>

      <s-section heading={`Step 2 — Apply approved changes (${approvedSuggestions.length} ready)`}>
        <p style={{ fontSize: "var(--ciq-text-sm)", color: "var(--ciq-text-secondary)", margin: "0 0 var(--ciq-space-3) 0" }}>
          Only items you explicitly approved appear here. You will see a
          before/after confirmation before anything updates Shopify.
        </p>

        {approvedSuggestions.length === 0 ? (
          <EmptyState
            icon="info"
            message="No approved changes waiting. Review drafts in AI Suggestions first."
            actionLabel="Open AI Suggestions"
            actionHref="/app/suggestions?tab=pending"
          />
        ) : (
          <>
            <div className="ciq-divider-list" style={{ marginBottom: "var(--ciq-space-3)" }}>
              {pagedSuggestions.map((s) => (
                <label
                  key={s.id}
                  className="ciq-compact-row"
                  style={{ justifyContent: "flex-start", alignItems: "flex-start", cursor: "pointer" }}
                >
                  <input
                    type="checkbox"
                    checked={selectedSuggestions.includes(s.id)}
                    onChange={() => toggleSuggestion(s.id)}
                  />
                  <span>
                    <strong>{s.productTitle}</strong> · {formatFieldLabel(s.fieldKey)}{" "}
                    <SuggestionStatusBadge status={s.status} />
                    <div style={{ color: "var(--ciq-text-muted)", fontSize: "var(--ciq-text-xs)" }}>
                      {s.finalValue.slice(0, 100)}
                      {s.finalValue.length > 100 ? "..." : ""}
                    </div>
                  </span>
                </label>
              ))}
            </div>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "var(--ciq-space-3)" }}>
              <s-button
                variant="primary"
                onClick={() => setConfirmApplyOpen(true)}
                {...(selectedSuggestions.length === 0 || isJobRunning
                  ? { disabled: true }
                  : {})}
              >
                Apply {selectedSuggestions.length} approved change(s)
              </s-button>
              {suggestionTotalPages > 1 && (
                <div style={{ display: "flex", gap: "var(--ciq-space-2)", alignItems: "center", fontSize: "var(--ciq-text-xs)", color: "var(--ciq-text-secondary)" }}>
                  <s-button onClick={() => setSuggestionPage((p) => Math.max(1, p - 1))} {...(suggestionPage <= 1 ? { disabled: true } : {})}>
                    Previous
                  </s-button>
                  <span>Page {suggestionPage} of {suggestionTotalPages}</span>
                  <s-button onClick={() => setSuggestionPage((p) => Math.min(suggestionTotalPages, p + 1))} {...(suggestionPage >= suggestionTotalPages ? { disabled: true } : {})}>
                    Next
                  </s-button>
                </div>
              )}
            </div>
          </>
        )}
      </s-section>

      <s-section heading="Recent update results">
        {recentHistory.length === 0 ? (
          <EmptyState
            icon="info"
            message="No Shopify updates recorded yet."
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
                  <th style={{ padding: "var(--ciq-space-2) var(--ciq-space-3) var(--ciq-space-2) 0", fontWeight: 600 }}>Date</th>
                  <th style={{ padding: "var(--ciq-space-2) var(--ciq-space-3)", fontWeight: 600 }}>Product</th>
                  <th style={{ padding: "var(--ciq-space-2) var(--ciq-space-3)", fontWeight: 600 }}>Field</th>
                  <th style={{ padding: "var(--ciq-space-2) var(--ciq-space-3)", fontWeight: 600 }}>Status</th>
                  <th style={{ padding: "var(--ciq-space-2) 0 var(--ciq-space-2) var(--ciq-space-3)", fontWeight: 600 }}>Details</th>
                </tr>
              </thead>
              <tbody>
                {recentHistory.map((h, idx) => (
                  <tr
                    key={h.id}
                    style={{
                      borderBottom:
                        idx === recentHistory.length - 1
                          ? "none"
                          : "1px solid var(--ciq-border)",
                    }}
                  >
                    <td style={{ padding: "var(--ciq-space-3) var(--ciq-space-3) var(--ciq-space-3) 0", fontSize: "var(--ciq-text-sm)", color: "var(--ciq-text-secondary)" }}>
                      {new Date(h.createdAt).toLocaleString()}
                    </td>
                    <td style={{ padding: "var(--ciq-space-3)", color: "var(--ciq-text)", fontWeight: 500 }}>
                      {h.productTitle}
                    </td>
                    <td style={{ padding: "var(--ciq-space-3)", color: "var(--ciq-text-secondary)" }}>
                      {formatFieldLabel(h.fieldKey)}
                    </td>
                    <td style={{ padding: "var(--ciq-space-3)" }}>
                      <UpdateStatusBadge status={h.status} />
                    </td>
                    <td
                      style={{
                        padding: "var(--ciq-space-3) 0 var(--ciq-space-3) var(--ciq-space-3)",
                        fontSize: "var(--ciq-text-xs)",
                        color: h.errorMessage ? "var(--ciq-critical)" : "var(--ciq-text-muted)",
                      }}
                    >
                      {h.errorMessage ?? "Updated successfully"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </s-section>

      <PageHelpSection
        items={[
          "Step 1 only creates drafts — nothing is written to Shopify yet.",
          "Step 2 always shows a confirmation preview before pushing approved changes.",
          "If a batch is running, you can leave this page and we will keep working.",
        ]}
      />
    </s-page>
  );
}

export const headers: HeadersFunction = (headersArgs) => {
  return boundary.headers(headersArgs);
};
