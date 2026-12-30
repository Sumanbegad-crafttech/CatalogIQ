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
import {
  DEFAULT_ENRICHABLE_FIELDS,
  type EnrichableField,
} from "../schemas/ai-enrichment.schema";
import { enqueueAiEnrichment } from "../../jobs/ai-enrichment.job";
import { enqueueBulkUpdate } from "../../jobs/bulk-update.job";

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

  const [products, approvedSuggestions, recentHistory, recentJobs] =
    await Promise.all([
      db.product.findMany({
        where: { shopId: shop.id, deletedAt: null },
        orderBy: [{ healthScore: "asc" }, { title: "asc" }],
        take: 100,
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
        take: 150,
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
      return { ok: false, error: "Select at least one field to optimize." };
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
        error: "Select at least one APPROVED suggestion to apply.",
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
  const { products, approvedSuggestions, recentHistory, latestJob } =
    useLoaderData<typeof loader>();
  const fetcher = useFetcher<typeof action>();
  const revalidator = useRevalidator();

  const [selectedProducts, setSelectedProducts] = useState<string[]>([]);
  const [selectedFields, setSelectedFields] = useState<EnrichableField[]>([
    "title",
    "description",
    "seoTitle",
    "seoDescription",
    "tags",
  ]);
  const [selectedSuggestions, setSelectedSuggestions] = useState<string[]>([]);
  const [polledJob, setPolledJob] = useState<JobSnapshot | null>(null);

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
        }
      } catch {
        // Ignore transient polling failures
      }
    }, 1500);
    return () => clearInterval(timer);
  }, [activeJob?.id, isJobRunning, revalidator]);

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

  const submitBulkApply = () => {
    const fd = new FormData();
    fd.set("intent", "bulk_apply");
    for (const id of selectedSuggestions) fd.append("suggestionIds", id);
    fetcher.submit(fd, { method: "POST" });
    setSelectedSuggestions([]);
  };

  return (
    <s-page heading="Bulk Optimization">
      {actionData?.error && (
        <s-section>
          <s-box padding="base" borderWidth="base" borderRadius="base" background="subdued">
            <s-paragraph>
              <strong>Error:</strong> {actionData.error}
            </s-paragraph>
          </s-box>
        </s-section>
      )}

      {activeJob && (
        <s-section heading="Active / Latest Batch Job">
          <s-box padding="base" borderWidth="base" borderRadius="base" background="subdued">
            <s-paragraph>
              <strong>{activeJob.type}</strong> — {activeJob.status} (
              {activeJob.processedItems} / {activeJob.totalItems || "?"} processed,{" "}
              {activeJob.successItems} succeeded, {activeJob.failedItems} failed)
            </s-paragraph>
            {activeJob.errorSummary && (
              <s-paragraph>
                <strong>Errors:</strong> {activeJob.errorSummary}
              </s-paragraph>
            )}
          </s-box>
        </s-section>
      )}

      <s-section heading="Step 1 — Generate Suggestions in Bulk">
        <s-paragraph>
          Choose products and fields to generate <strong>PENDING</strong> AI
          drafts. Estimated AI requests:{" "}
          <strong>{selectedProducts.length}</strong> product(s) ×{" "}
          <strong>{selectedFields.length}</strong> field(s). Review all drafts in{" "}
          <s-link href="/app/suggestions">AI Suggestions</s-link> before applying.
        </s-paragraph>

        <div style={{ display: "flex", gap: "10px", flexWrap: "wrap", margin: "10px 0" }}>
          {DEFAULT_ENRICHABLE_FIELDS.map((field) => (
            <label key={field} style={{ fontSize: "13px", display: "flex", gap: "4px", alignItems: "center" }}>
              <input
                type="checkbox"
                checked={selectedFields.includes(field)}
                onChange={() => toggleField(field)}
              />
              {field}
            </label>
          ))}
        </div>

        <div style={{ maxHeight: "220px", overflowY: "auto", border: "1px solid #e1e3e5", borderRadius: "6px", padding: "8px", marginBottom: "10px" }}>
          {products.length === 0 ? (
            <s-paragraph>No products synced yet.</s-paragraph>
          ) : (
            products.map((p) => (
              <label
                key={p.id}
                style={{ display: "flex", gap: "8px", padding: "4px 2px", fontSize: "13px", alignItems: "center" }}
              >
                <input
                  type="checkbox"
                  checked={selectedProducts.includes(p.id)}
                  onChange={() => toggleProduct(p.id)}
                />
                <span>
                  {p.title}{" "}
                  <span style={{ color: "#616161" }}>
                    (Score: {p.healthScore ?? "—"}, {p.openIssues} open issues)
                  </span>
                </span>
              </label>
            ))
          )}
        </div>

        <s-button
          onClick={submitBulkGenerate}
          {...(selectedProducts.length === 0 || isJobRunning
            ? { disabled: true }
            : {})}
        >
          Generate suggestions for {selectedProducts.length} product(s)
        </s-button>
      </s-section>

      <s-section heading={`Step 2 — Apply Approved Changes (${approvedSuggestions.length} ready)`}>
        <s-paragraph>
          Only suggestions explicitly marked <strong>APPROVED</strong> or{" "}
          <strong>EDITED_APPROVED</strong> appear here. Rejected and pending
          items are never modified.
        </s-paragraph>

        {approvedSuggestions.length === 0 ? (
          <s-paragraph>
            No approved suggestions ready to apply. Approve suggestions in{" "}
            <s-link href="/app/suggestions">AI Suggestions</s-link>.
          </s-paragraph>
        ) : (
          <>
            <div style={{ maxHeight: "240px", overflowY: "auto", border: "1px solid #e1e3e5", borderRadius: "6px", padding: "8px", marginBottom: "10px" }}>
              {approvedSuggestions.map((s) => (
                <label
                  key={s.id}
                  style={{ display: "flex", gap: "8px", padding: "5px 2px", fontSize: "13px", alignItems: "flex-start" }}
                >
                  <input
                    type="checkbox"
                    checked={selectedSuggestions.includes(s.id)}
                    onChange={() => toggleSuggestion(s.id)}
                  />
                  <span>
                    <strong>{s.productTitle}</strong> · {s.fieldKey} ({s.status}):{" "}
                    <span style={{ color: "#4b5563" }}>
                      {s.finalValue.slice(0, 90)}
                      {s.finalValue.length > 90 ? "..." : ""}
                    </span>
                  </span>
                </label>
              ))}
            </div>
            <s-button
              variant="primary"
              onClick={submitBulkApply}
              {...(selectedSuggestions.length === 0 || isJobRunning
                ? { disabled: true }
                : {})}
            >
              Apply {selectedSuggestions.length} approved change(s) to Shopify
            </s-button>
          </>
        )}
      </s-section>

      <s-section heading="Recent Update Results">
        {recentHistory.length === 0 ? (
          <s-paragraph>No Shopify updates recorded yet.</s-paragraph>
        ) : (
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse" }}>
              <thead>
                <tr style={{ textAlign: "left", borderBottom: "1px solid #ddd" }}>
                  <th style={{ padding: "8px" }}>Date</th>
                  <th style={{ padding: "8px" }}>Product</th>
                  <th style={{ padding: "8px" }}>Field</th>
                  <th style={{ padding: "8px" }}>Status</th>
                  <th style={{ padding: "8px" }}>Details</th>
                </tr>
              </thead>
              <tbody>
                {recentHistory.map((h) => (
                  <tr key={h.id} style={{ borderBottom: "1px solid #eee" }}>
                    <td style={{ padding: "8px" }}>
                      {new Date(h.createdAt).toLocaleString()}
                    </td>
                    <td style={{ padding: "8px" }}>{h.productTitle}</td>
                    <td style={{ padding: "8px" }}>{h.fieldKey}</td>
                    <td style={{ padding: "8px" }}>{h.status}</td>
                    <td style={{ padding: "8px", fontSize: "12px", color: "#991b1b" }}>
                      {h.errorMessage ?? "OK"}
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
