import { useRef, useState } from "react";
import type { HeadersFunction, LoaderFunctionArgs } from "react-router";
import { useLoaderData, useRevalidator } from "react-router";
import { useAppBridge } from "@shopify/app-bridge-react";
import { boundary } from "@shopify/shopify-app-react-router/server";
import db from "../db.server";
import { requireShop } from "../services/auth.server";
import {
  buildShopifyAdminProductUrl,
  getProductDetailForShop,
} from "../services/dashboard.server";
import { getFixActionForIssue } from "../services/issue-fix.server";
import {
  ConfirmModal,
  EmptyState,
  IssueRow,
  PageHelpSection,
  ScoreGauge,
  formatFieldLabel,
} from "../components/ui";
import { SuggestionStatusBadge } from "../components/SuggestionStatusBadge";
import {
  QuickFixModal,
  type QuickFixIssueItem,
} from "../components/QuickFixModal";

export const loader = async ({ request, params }: LoaderFunctionArgs) => {
  const { shop } = await requireShop(request);
  const productId = params.id;

  if (!productId) {
    throw new Response("Product ID is required", { status: 400 });
  }

  const [product, allShopProducts] = await Promise.all([
    getProductDetailForShop(shop.id, productId),
    db.product.findMany({
      where: { shopId: shop.id, deletedAt: null },
      orderBy: [{ healthScore: "asc" }, { title: "asc" }],
      select: { id: true, title: true },
    }),
  ]);

  if (!product) {
    throw new Response("Product not found", { status: 404 });
  }

  const idx = allShopProducts.findIndex((p) => p.id === product.id);
  const prevProduct = idx > 0 ? allShopProducts[idx - 1] : null;
  const nextProduct =
    idx >= 0 && idx < allShopProducts.length - 1
      ? allShopProducts[idx + 1]
      : null;

  const suggestions = await db.aiSuggestion.findMany({
    where: {
      shopId: shop.id,
      productId: product.id,
      status: { in: ["PENDING", "APPROVED", "EDITED_APPROVED"] },
    },
    include: {
      approvalRecords: { orderBy: { decidedAt: "desc" }, take: 1 },
    },
    orderBy: { createdAt: "desc" },
  });

  const adminUrl = buildShopifyAdminProductUrl(
    shop.shopDomain,
    product.shopifyProductId,
  );

  const url = new URL(request.url);
  const backParams = new URLSearchParams();
  for (const key of ["q", "filter", "severity", "page"]) {
    const val = url.searchParams.get(key);
    if (val) backParams.set(key, val);
  }
  const backQuery = backParams.toString();

  return {
    adminUrl,
    prevProduct,
    nextProduct,
    backHref: backQuery ? `/app/products?${backQuery}` : "/app/products",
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
          fixAction: getFixActionForIssue(i.issueCode, i.fieldKey),
        })),
      resolvedIssues: product.auditIssues
        .filter((i) => i.status === "RESOLVED")
        .map((i) => ({
          id: i.id,
          fieldKey: i.fieldKey,
          issueCode: i.issueCode,
          resolvedAt: i.resolvedAt ? i.resolvedAt.toISOString() : null,
        })),
      suggestions: suggestions.map((s) => ({
        id: s.id,
        fieldKey: s.fieldKey,
        originalValue: s.originalValue,
        suggestedValue: s.suggestedValue,
        finalValue:
          s.status === "EDITED_APPROVED" && s.approvalRecords[0]?.editedValue
            ? s.approvalRecords[0].editedValue
            : s.suggestedValue,
        status: s.status,
        evidenceStatus: s.evidenceStatus,
      })),
    },
  };
};

export default function ProductDetailPage() {
  const { product, adminUrl, prevProduct, nextProduct, backHref } =
    useLoaderData<typeof loader>();
  const revalidator = useRevalidator();
  const shopify = useAppBridge();

  const [quickFixIssue, setQuickFixIssue] = useState<QuickFixIssueItem | null>(null);
  const [aiBatchBusy, setAiBatchBusy] = useState(false);
  const aiBatchInFlightRef = useRef(false);
  const [aiBatchError, setAiBatchError] = useState<string | null>(null);
  const [confirmBatchApply, setConfirmBatchApply] = useState(false);

  const totalIssuesEver = product.resolvedIssues.length + product.openIssues.length;

  const aiFixableFields = Array.from(
    new Set(
      product.openIssues
        .filter((i) => i.fixAction.kind === "AI")
        .map((i) => i.fixAction.fieldKey),
    ),
  );
  const approvedSuggestions = product.suggestions.filter(
    (s) => s.status === "APPROVED" || s.status === "EDITED_APPROVED",
  );

  const groups: Array<{
    key: "ERROR" | "WARNING" | "SUGGESTION";
    title: string;
    items: typeof product.openIssues;
  }> = [
    {
      key: "ERROR",
      title: "Errors (fix first)",
      items: product.openIssues.filter((i) => i.issueType === "ERROR"),
    },
    {
      key: "WARNING",
      title: "Warnings",
      items: product.openIssues.filter((i) => i.issueType === "WARNING"),
    },
    {
      key: "SUGGESTION",
      title: "Suggestions",
      items: product.openIssues.filter((i) => i.issueType === "SUGGESTION"),
    },
  ];

  const getCurrentFieldValue = (fieldKey: string): string | null => {
    switch (fieldKey) {
      case "title":
        return product.title;
      case "description":
        return product.descriptionText;
      case "productType":
        return product.productType;
      case "seoTitle":
        return product.seoTitle;
      case "seoDescription":
        return product.seoDescription;
      case "tags":
        return product.tags.join(", ");
      default:
        return null;
    }
  };

  const handleFixAllWithAI = async () => {
    if (aiFixableFields.length === 0 || aiBatchInFlightRef.current) return;
    aiBatchInFlightRef.current = true;
    setAiBatchBusy(true);
    setAiBatchError(null);
    try {
      const fd = new FormData();
      fd.set("intent", "generate_all_ai_for_product");
      fd.set("productId", product.id);
      for (const f of aiFixableFields) fd.append("fields", f);

      const res = await fetch("/app/api/issue-fix", { method: "POST", body: fd });
      const data = (await res.json()) as {
        ok?: boolean;
        message?: string;
        error?: string;
      };
      if (!res.ok || !data.ok) {
        setAiBatchError(
          data.error ?? "We couldn't generate suggestions right now. Please try again.",
        );
        return;
      }
      shopify.toast.show(data.message ?? "AI suggestions ready for review.");
      revalidator.revalidate();
    } catch {
      setAiBatchError("Network error while generating suggestions. Please try again.");
    } finally {
      aiBatchInFlightRef.current = false;
      setAiBatchBusy(false);
    }
  };

  const handleApplyAllApproved = async () => {
    setConfirmBatchApply(false);
    setAiBatchBusy(true);
    setAiBatchError(null);
    let okCount = 0;
    let failCount = 0;
    try {
      for (const s of approvedSuggestions) {
        const fd = new FormData();
        fd.set("intent", "apply_suggestion");
        fd.set("suggestionId", s.id);
        const res = await fetch("/app/api/issue-fix", { method: "POST", body: fd });
        const data = (await res.json()) as { ok?: boolean };
        if (res.ok && data.ok) okCount += 1;
        else failCount += 1;
      }
      shopify.toast.show(
        failCount > 0
          ? `Applied ${okCount}, failed ${failCount}. Check AI Suggestions → Failed.`
          : `Applied ${okCount} change${okCount === 1 ? "" : "s"} to Shopify.`,
      );
      revalidator.revalidate();
    } finally {
      setAiBatchBusy(false);
    }
  };

  return (
    <s-page heading={product.title}>
      <s-link slot="breadcrumb-actions" href={backHref}>
        Products and Issues
      </s-link>
      {aiFixableFields.length > 0 ? (
        <s-button
          slot="primary-action"
          onClick={handleFixAllWithAI}
          {...(aiBatchBusy ? { loading: true, disabled: true } : {})}
        >
          Fix all with AI ({aiFixableFields.length})
        </s-button>
      ) : adminUrl ? (
        <s-button slot="primary-action" href={adminUrl} target="_blank">
          Open in Shopify
        </s-button>
      ) : null}
      {adminUrl && aiFixableFields.length > 0 && (
        <s-button slot="secondary-actions" href={adminUrl} target="_blank">
          Open in Shopify
        </s-button>
      )}

      {quickFixIssue && (
        <QuickFixModal
          issue={quickFixIssue}
          onClose={() => setQuickFixIssue(null)}
          onFixed={() => revalidator.revalidate()}
        />
      )}

      {confirmBatchApply && (
        <ConfirmModal
          title="Confirm batch update to Shopify"
          description={`This will apply ${approvedSuggestions.length} approved field change(s) to "${product.title}" in Shopify.`}
          confirmLabel="Confirm & Apply"
          onConfirm={handleApplyAllApproved}
          onCancel={() => setConfirmBatchApply(false)}
        >
          <div style={{ display: "flex", flexDirection: "column", gap: "var(--ciq-space-2)" }}>
            {approvedSuggestions.map((s) => (
              <div
                key={s.id}
                className="ciq-card ciq-card--subdued"
                style={{ padding: "var(--ciq-space-2) var(--ciq-space-3)", fontSize: "var(--ciq-text-xs)" }}
              >
                <strong style={{ color: "var(--ciq-text)" }}>{formatFieldLabel(s.fieldKey)}</strong>
                <div style={{ color: "var(--ciq-text-muted)" }}>
                  Before: {s.originalValue?.slice(0, 100) || "— (Empty)"}
                </div>
                <div style={{ color: "var(--ciq-success)" }}>
                  After: {s.finalValue.slice(0, 100)}
                </div>
              </div>
            ))}
          </div>
        </ConfirmModal>
      )}

      {/* Prev / Next navigation bar */}
      <s-section>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "10px" }}>
          <s-link href={backHref}>← Back to list</s-link>
          <div style={{ display: "flex", gap: "8px" }}>
            {prevProduct && (
              <s-button href={`/app/products/${prevProduct.id}`}>
                ← Previous product
              </s-button>
            )}
            {nextProduct && (
              <s-button href={`/app/products/${nextProduct.id}`}>
                Next product →
              </s-button>
            )}
          </div>
        </div>
      </s-section>

      <s-section heading="Product data score">
        <div
          className="ciq-card"
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            flexWrap: "wrap",
            gap: "var(--ciq-space-4)",
          }}
        >
          <ScoreGauge
            score={product.healthScore}
            openIssueCount={product.openIssues.length}
            size={84}
            helpHref="/app/reports"
            label="Product data score"
          />
          <div style={{ fontSize: "var(--ciq-text-sm)", color: "var(--ciq-text-secondary)" }}>
            <strong>
              {product.resolvedIssues.length} of {totalIssuesEver}
            </strong>{" "}
            issue{totalIssuesEver === 1 ? "" : "s"} fixed
          </div>
        </div>
      </s-section>

      {aiBatchError && (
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
            {aiBatchError}
          </div>
        </s-section>
      )}

      <div id="fix-panel">
        <s-section heading={`Fix issues (${product.openIssues.length} open)`}>
          {product.openIssues.length === 0 ? (
            <EmptyState
              icon="check-circle"
              message="No open issues for this product. It looks store-ready."
            />
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: "var(--ciq-space-6)" }}>
              {groups
                .filter((g) => g.items.length > 0)
                .map((group) => (
                  <div key={group.key}>
                    <h3
                      style={{
                        margin: "0 0 var(--ciq-space-2) 0",
                        fontSize: "var(--ciq-text-base)",
                        color: "var(--ciq-text)",
                      }}
                    >
                      {group.title} ({group.items.length})
                    </h3>
                    <div style={{ display: "flex", flexDirection: "column", gap: "var(--ciq-space-2)" }}>
                      {group.items.map((issue) => (
                        <IssueRow
                          key={issue.id}
                          severity={issue.issueType}
                          fieldLabel={formatFieldLabel(issue.fieldKey)}
                          message={issue.message}
                          reason={issue.whyFlagged}
                          action={
                            issue.fixAction.kind === "OPEN_SHOPIFY" && adminUrl ? (
                              <s-button href={adminUrl} target="_blank">
                                Open in Shopify
                              </s-button>
                            ) : (
                              <s-button
                                variant="primary"
                                onClick={() =>
                                  setQuickFixIssue({
                                    id: issue.id,
                                    productId: product.id,
                                    productTitle: product.title,
                                    adminUrl,
                                    issueCode: issue.issueCode,
                                    fieldKey: issue.fieldKey,
                                    severity: issue.issueType,
                                    message: issue.message,
                                    whyFlagged: issue.whyFlagged,
                                    currentValue: getCurrentFieldValue(issue.fieldKey),
                                    actionKind: issue.fixAction.kind,
                                    instruction: issue.fixAction.instruction,
                                  })
                                }
                              >
                                {issue.fixAction.buttonLabel}
                              </s-button>
                            )
                          }
                        />
                      ))}
                    </div>
                  </div>
                ))}
            </div>
          )}
        </s-section>
      </div>

      {product.suggestions.length > 0 && (
        <s-section heading={`Drafts & approved items (${product.suggestions.length})`}>
          <div style={{ display: "flex", flexDirection: "column", gap: "var(--ciq-space-2)" }}>
            {product.suggestions.map((s) => (
              <div
                key={s.id}
                className="ciq-card"
                style={{
                  padding: "var(--ciq-space-3)",
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  flexWrap: "wrap",
                  gap: "var(--ciq-space-2)",
                }}
              >
                <div>
                  <strong style={{ color: "var(--ciq-text)" }}>
                    {formatFieldLabel(s.fieldKey)}
                  </strong>{" "}
                  <SuggestionStatusBadge status={s.status} />
                  <div
                    style={{
                      fontSize: "var(--ciq-text-xs)",
                      color: "var(--ciq-text-muted)",
                      marginTop: "var(--ciq-space-1)",
                    }}
                  >
                    {s.finalValue.slice(0, 120)}
                    {s.finalValue.length > 120 ? "..." : ""}
                  </div>
                </div>
                <s-link href={`/app/suggestions?productId=${product.id}`}>
                  Review in AI Suggestions
                </s-link>
              </div>
            ))}
          </div>
          {approvedSuggestions.length > 0 && (
            <div style={{ marginTop: "12px" }}>
              <s-button
                variant="primary"
                onClick={() => setConfirmBatchApply(true)}
                {...(aiBatchBusy ? { disabled: true } : {})}
              >
                Apply all approved for this product ({approvedSuggestions.length})
              </s-button>
            </div>
          )}
        </s-section>
      )}

      {product.resolvedIssues.length > 0 && (
        <s-section heading={`Fixed history (${product.resolvedIssues.length})`}>
          <s-unordered-list>
            {product.resolvedIssues.map((ri) => (
              <s-list-item key={ri.id}>
                <strong>{formatFieldLabel(ri.fieldKey)}</strong> — fixed{" "}
                {ri.resolvedAt ? new Date(ri.resolvedAt).toLocaleString() : ""}
              </s-list-item>
            ))}
          </s-unordered-list>
        </s-section>
      )}

      <s-section slot="aside" heading="Product snapshot">
        <s-paragraph>
          <strong>Category:</strong> {product.category ?? "Missing"}
        </s-paragraph>
        <s-paragraph>
          <strong>Type:</strong> {product.productType ?? "Missing"}
        </s-paragraph>
        <s-paragraph>
          <strong>Brand:</strong> {product.vendor ?? "—"}
        </s-paragraph>
        <s-paragraph>
          <strong>Variants / Photos:</strong> {product.variantCount} /{" "}
          {product.imageCount}
        </s-paragraph>
        <s-paragraph>
          <strong>Tags:</strong>{" "}
          {product.tags.length > 0 ? product.tags.join(", ") : "None"}
        </s-paragraph>
      </s-section>

      <PageHelpSection
        items={[
          "Use Fix all with AI to draft suggestions for all text issues on this product at once.",
          "Unknown facts (like material or fit) require manual confirmation so AI never guesses.",
          "Use Previous / Next product to move through your catalog without going back to the list.",
        ]}
      />
    </s-page>
  );
}

export const headers: HeadersFunction = (headersArgs) => {
  return boundary.headers(headersArgs);
};
