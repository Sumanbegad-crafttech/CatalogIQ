import type {
  ActionFunctionArgs,
  HeadersFunction,
  LoaderFunctionArgs,
} from "react-router";
import { useFetcher, useLoaderData, useRevalidator } from "react-router";
import { useEffect, useState } from "react";
import { boundary } from "@shopify/shopify-app-react-router/server";
import db from "../db.server";
import { requireShop } from "../services/auth.server";
import {
  buildShopifyAdminProductUrl,
  getProductDetailForShop,
} from "../services/dashboard.server";
import { enqueueAiEnrichment } from "../../jobs/ai-enrichment.job";

export const loader = async ({ request, params }: LoaderFunctionArgs) => {
  const { shop } = await requireShop(request);
  const productId = params.id;

  if (!productId) {
    throw new Response("Product ID is required", { status: 400 });
  }

  const product = await getProductDetailForShop(shop.id, productId);
  if (!product) {
    throw new Response("Product not found", { status: 404 });
  }

  const pendingSuggestions = await db.aiSuggestion.findMany({
    where: {
      shopId: shop.id,
      productId: product.id,
      status: "PENDING",
    },
    orderBy: { createdAt: "desc" },
  });

  const adminUrl = buildShopifyAdminProductUrl(
    shop.shopDomain,
    product.shopifyProductId,
  );

  return {
    adminUrl,
    product: {
      id: product.id,
      title: product.title,
      status: product.status,
      vendor: product.vendor,
      productType: product.productType,
      category: product.category,
      descriptionText: product.descriptionText,
      tags: product.tags,
      seoTitle: product.seoTitle,
      seoDescription: product.seoDescription,
      healthScore: product.healthScore,
      lastScannedAt: product.lastScannedAt
        ? product.lastScannedAt.toISOString()
        : null,
      lastSyncedAt: product.lastSyncedAt
        ? product.lastSyncedAt.toISOString()
        : null,
      variantCount: product.variants.length,
      imageCount: product.images.length,
      openIssues: product.auditIssues
        .filter((i) => i.status === "OPEN")
        .map((i) => ({
          id: i.id,
          fieldKey: i.fieldKey,
          issueType: i.issueType,
          issueCode: i.issueCode,
          message: i.message,
          whyFlagged: i.whyFlagged,
          howToFix: i.howToFix,
          source: i.source,
        })),
      resolvedIssues: product.auditIssues
        .filter((i) => i.status === "RESOLVED")
        .map((i) => ({
          id: i.id,
          fieldKey: i.fieldKey,
          issueCode: i.issueCode,
          resolvedAt: i.resolvedAt ? i.resolvedAt.toISOString() : null,
        })),
      pendingSuggestions: pendingSuggestions.map((s) => ({
        id: s.id,
        fieldKey: s.fieldKey,
        originalValue: s.originalValue,
        suggestedValue: s.suggestedValue,
        explanation: s.explanation,
        evidenceStatus: s.evidenceStatus,
        provider: s.provider,
        model: s.model,
        createdAt: s.createdAt.toISOString(),
      })),
    },
  };
};

export const action = async ({ request, params }: ActionFunctionArgs) => {
  const { shop } = await requireShop(request);
  const productId = params.id;

  if (!productId) {
    return Response.json({ error: "Missing product ID" }, { status: 400 });
  }

  const product = await getProductDetailForShop(shop.id, productId);
  if (!product) {
    return Response.json({ error: "Product not found" }, { status: 404 });
  }

  const { job } = await enqueueAiEnrichment(shop.id, [product.id]);
  return { ok: true, jobId: job.id };
};

function severityStyles(severity: string) {
  if (severity === "ERROR") return { bg: "#fee2e2", color: "#991b1b" };
  if (severity === "WARNING") return { bg: "#fef3c7", color: "#92400e" };
  return { bg: "#e0f2fe", color: "#075985" };
}

export default function ProductDetailPage() {
  const { product, adminUrl } = useLoaderData<typeof loader>();
  const fetcher = useFetcher<typeof action>();
  const revalidator = useRevalidator();
  const [aiJobStatus, setAiJobStatus] = useState<{
    status: string;
    errorSummary: string | null;
  } | null>(null);

  useEffect(() => {
    const data = fetcher.data as { ok?: boolean; jobId?: string } | undefined;
    if (!data?.ok || !data.jobId) return;

    const timer = setInterval(async () => {
      try {
        const res = await fetch(`/app/jobs/${data.jobId}`);
        if (!res.ok) return;
        const job = (await res.json()) as {
          status: string;
          errorSummary: string | null;
        };
        setAiJobStatus({ status: job.status, errorSummary: job.errorSummary });
        if (job.status !== "QUEUED" && job.status !== "RUNNING") {
          clearInterval(timer);
          revalidator.revalidate();
        }
      } catch {
        // Ignore transient polling failures
      }
    }, 1500);

    return () => clearInterval(timer);
  }, [fetcher.data, revalidator]);

  return (
    <s-page heading={product.title}>
      <s-link slot="breadcrumb-actions" href="/app/products">
        Products / Audit
      </s-link>
      <s-button
        slot="primary-action"
        onClick={() => fetcher.submit({}, { method: "POST" })}
        {...(fetcher.state !== "idle" ? { loading: true } : {})}
      >
        Generate suggestions
      </s-button>
      {adminUrl && (
        <s-button slot="secondary-actions" href={adminUrl} target="_blank">
          Open in Shopify Admin
        </s-button>
      )}

      <s-section heading="Audit Summary">
        <s-paragraph>
          <strong>Health Score:</strong>{" "}
          {product.healthScore !== null
            ? `${product.healthScore} / 100`
            : "Not scanned yet"}{" "}
          · <strong>Open Issues:</strong> {product.openIssues.length} ·{" "}
          <strong>Resolved Issues:</strong> {product.resolvedIssues.length}
        </s-paragraph>
        <s-paragraph>
          <strong>Last Scanned:</strong>{" "}
          {product.lastScannedAt
            ? new Date(product.lastScannedAt).toLocaleString()
            : "—"}{" "}
          · <strong>Last Synced:</strong>{" "}
          {product.lastSyncedAt
            ? new Date(product.lastSyncedAt).toLocaleString()
            : "—"}
        </s-paragraph>
      </s-section>

      <s-section heading={`Pending AI Suggestions (${product.pendingSuggestions.length})`}>
        {aiJobStatus?.errorSummary && (
          <s-box padding="base" borderWidth="base" borderRadius="base" background="subdued">
            <s-paragraph>
              <strong>AI Generation Failed ({aiJobStatus.status}):</strong>{" "}
              {aiJobStatus.errorSummary}
            </s-paragraph>
          </s-box>
        )}
        {aiJobStatus &&
          (aiJobStatus.status === "QUEUED" || aiJobStatus.status === "RUNNING") && (
            <s-paragraph>Generating AI suggestions...</s-paragraph>
          )}
        {product.pendingSuggestions.length === 0 ? (
          <s-paragraph>
            No pending suggestions yet. Click{" "}
            <strong>Generate suggestions</strong> to draft improvements. Nothing
            is ever written to Shopify without your approval.
          </s-paragraph>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
            {product.pendingSuggestions.map((s) => (
              <div
                key={s.id}
                style={{
                  border: "1px solid #e1e3e5",
                  borderRadius: "8px",
                  padding: "12px",
                  background: "#ffffff",
                }}
              >
                <div style={{ display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap", marginBottom: "6px" }}>
                  <strong>{s.fieldKey}</strong>
                  <span style={{ fontSize: "11px", padding: "2px 7px", borderRadius: "10px", background: "#f3f4f6", color: "#374151" }}>
                    PENDING (read-only preview)
                  </span>
                  <span
                    style={{
                      fontSize: "11px",
                      padding: "2px 7px",
                      borderRadius: "10px",
                      background:
                        s.evidenceStatus === "NEEDS_CONFIRMATION"
                          ? "#fef3c7"
                          : "#d1fae5",
                      color:
                        s.evidenceStatus === "NEEDS_CONFIRMATION"
                          ? "#92400e"
                          : "#065f46",
                    }}
                  >
                    {s.evidenceStatus}
                  </span>
                </div>
                <p style={{ margin: "4px 0", fontSize: "13px" }}>{s.suggestedValue}</p>
                {s.explanation && (
                  <p style={{ margin: "4px 0", fontSize: "12px", color: "#616161" }}>
                    {s.explanation}
                  </p>
                )}
              </div>
            ))}
          </div>
        )}
      </s-section>

      <s-section heading={`Open Issues (${product.openIssues.length})`}>
        {product.openIssues.length === 0 ? (
          <s-paragraph>
            No open audit issues found for this product.
          </s-paragraph>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
            {product.openIssues.map((issue) => {
              const style = severityStyles(issue.issueType);
              return (
                <div
                  key={issue.id}
                  style={{
                    border: "1px solid #e1e3e5",
                    borderRadius: "8px",
                    padding: "14px",
                    background: "#ffffff",
                  }}
                >
                  <div
                    style={{
                      display: "flex",
                      gap: "8px",
                      alignItems: "center",
                      flexWrap: "wrap",
                      marginBottom: "6px",
                    }}
                  >
                    <span
                      style={{
                        padding: "2px 8px",
                        borderRadius: "10px",
                        fontSize: "11px",
                        fontWeight: 600,
                        background: style.bg,
                        color: style.color,
                      }}
                    >
                      {issue.issueType}
                    </span>
                    <span
                      style={{
                        padding: "2px 8px",
                        borderRadius: "10px",
                        fontSize: "11px",
                        fontWeight: 600,
                        background: "#f3f4f6",
                        color: "#374151",
                      }}
                    >
                      {issue.source === "RULE" ? "Rule" : issue.source}
                    </span>
                    <strong style={{ fontSize: "13px" }}>
                      Field: {issue.fieldKey}
                    </strong>
                    <span style={{ fontSize: "12px", color: "#616161" }}>
                      ({issue.issueCode})
                    </span>
                  </div>
                  <p style={{ margin: "4px 0", fontWeight: 500 }}>
                    {issue.message}
                  </p>
                  <p style={{ margin: "4px 0", fontSize: "13px", color: "#4b5563" }}>
                    <strong>Why flagged:</strong> {issue.whyFlagged}
                  </p>
                  <p style={{ margin: "4px 0", fontSize: "13px", color: "#065f46" }}>
                    <strong>How to fix:</strong> {issue.howToFix}
                  </p>
                </div>
              );
            })}
          </div>
        )}
      </s-section>

      {product.resolvedIssues.length > 0 && (
        <s-section heading={`Resolved History (${product.resolvedIssues.length})`}>
          <s-unordered-list>
            {product.resolvedIssues.map((ri) => (
              <s-list-item key={ri.id}>
                <strong>{ri.issueCode}</strong> ({ri.fieldKey}) — resolved{" "}
                {ri.resolvedAt
                  ? new Date(ri.resolvedAt).toLocaleString()
                  : ""}
              </s-list-item>
            ))}
          </s-unordered-list>
        </s-section>
      )}

      <s-section slot="aside" heading="Product Data">
        <s-paragraph>
          <strong>Status:</strong> {product.status}
        </s-paragraph>
        <s-paragraph>
          <strong>Category:</strong> {product.category ?? "Missing"}
        </s-paragraph>
        <s-paragraph>
          <strong>Product Type:</strong> {product.productType ?? "Missing"}
        </s-paragraph>
        <s-paragraph>
          <strong>Vendor:</strong> {product.vendor ?? "—"}
        </s-paragraph>
        <s-paragraph>
          <strong>Variants / Images:</strong> {product.variantCount} /{" "}
          {product.imageCount}
        </s-paragraph>
        <s-paragraph>
          <strong>Tags:</strong>{" "}
          {product.tags.length > 0 ? product.tags.join(", ") : "None"}
        </s-paragraph>
        <s-paragraph>
          <strong>SEO Title:</strong> {product.seoTitle ?? "Missing"}
        </s-paragraph>
        <s-paragraph>
          <strong>SEO Description:</strong> {product.seoDescription ?? "Missing"}
        </s-paragraph>
      </s-section>
    </s-page>
  );
}

export const headers: HeadersFunction = (headersArgs) => {
  return boundary.headers(headersArgs);
};
