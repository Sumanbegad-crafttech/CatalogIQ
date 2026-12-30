import { useState } from "react";
import type { HeadersFunction, LoaderFunctionArgs } from "react-router";
import { useLoaderData, useRevalidator } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";
import db from "../db.server";
import { requireShop } from "../services/auth.server";
import {
  buildShopifyAdminProductUrl,
  getProductDetailForShop,
} from "../services/dashboard.server";
import { getFixActionForIssue } from "../services/issue-fix.server";
import {
  PageHelpSection,
  SeverityBadge,
  formatFieldLabel,
  formatScoreSummary,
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

  const product = await getProductDetailForShop(shop.id, productId);
  if (!product) {
    throw new Response("Product not found", { status: 404 });
  }

  const pendingSuggestions = await db.aiSuggestion.findMany({
    where: {
      shopId: shop.id,
      productId: product.id,
      status: { in: ["PENDING", "APPROVED", "EDITED_APPROVED"] },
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
      suggestions: pendingSuggestions.map((s) => ({
        id: s.id,
        fieldKey: s.fieldKey,
        suggestedValue: s.suggestedValue,
        status: s.status,
        evidenceStatus: s.evidenceStatus,
      })),
    },
  };
};

export default function ProductDetailPage() {
  const { product, adminUrl } = useLoaderData<typeof loader>();
  const revalidator = useRevalidator();
  const [quickFixIssue, setQuickFixIssue] = useState<QuickFixIssueItem | null>(null);

  const summary = formatScoreSummary(
    product.healthScore,
    product.openIssues.length,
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

  return (
    <s-page heading={product.title}>
      <s-link slot="breadcrumb-actions" href="/app/products">
        Products and Issues
      </s-link>
      {adminUrl && (
        <s-button slot="primary-action" href={adminUrl} target="_blank">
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

      <s-section heading="Product data score">
        <div style={{ display: "flex", gap: "16px", flexWrap: "wrap", alignItems: "center" }}>
          <div style={{ fontSize: "26px", fontWeight: 700, color: summary.color }}>
            {product.healthScore !== null ? `${product.healthScore} / 100` : "—"}
          </div>
          <div>
            <div style={{ fontWeight: 600, color: summary.color }}>{summary.label}</div>
            <div style={{ fontSize: "13px", color: "#4b5563" }}>
              {product.resolvedIssues.length} fixed · {product.openIssues.length} remaining
            </div>
          </div>
        </div>
      </s-section>

      <div id="fix-panel">
        <s-section heading={`Fix issues (${product.openIssues.length} open)`}>
          {product.openIssues.length === 0 ? (
            <s-box padding="base" borderWidth="base" borderRadius="base" background="subdued">
              <div style={{ display: "flex", gap: "8px", alignItems: "center" }}>
                <SeverityBadge severity="CLEAN" />
                <span>No open issues for this product.</span>
              </div>
            </s-box>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: "18px" }}>
              {groups
                .filter((g) => g.items.length > 0)
                .map((group) => (
                  <div key={group.key}>
                    <h3 style={{ margin: "0 0 8px 0", fontSize: "14px", color: "#1f2937" }}>
                      {group.title} ({group.items.length})
                    </h3>
                    <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                      {group.items.map((issue) => (
                        <div
                          key={issue.id}
                          style={{
                            border: "1px solid #e1e3e5",
                            borderRadius: "8px",
                            padding: "14px",
                            background: "#ffffff",
                            display: "flex",
                            justifyContent: "space-between",
                            alignItems: "center",
                            flexWrap: "wrap",
                            gap: "12px",
                          }}
                        >
                          <div style={{ maxWidth: "560px" }}>
                            <div style={{ display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap", marginBottom: "4px" }}>
                              <SeverityBadge severity={issue.issueType} />
                              <strong>{formatFieldLabel(issue.fieldKey)}</strong>
                            </div>
                            <p style={{ margin: "2px 0", fontSize: "14px", fontWeight: 500 }}>
                              {issue.message}
                            </p>
                            <p style={{ margin: "2px 0", fontSize: "12px", color: "#4b5563" }}>
                              Why it matters: {issue.whyFlagged}
                            </p>
                          </div>

                          <div>
                            {issue.fixAction.kind === "OPEN_SHOPIFY" && adminUrl ? (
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
                            )}
                          </div>
                        </div>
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
          <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
            {product.suggestions.map((s) => (
              <div
                key={s.id}
                style={{
                  border: "1px solid #e1e3e5",
                  borderRadius: "6px",
                  padding: "10px",
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  flexWrap: "wrap",
                  gap: "8px",
                }}
              >
                <div>
                  <strong>{formatFieldLabel(s.fieldKey)}</strong>{" "}
                  <SuggestionStatusBadge status={s.status} />
                </div>
                <s-link href={`/app/suggestions?productId=${product.id}`}>
                  Review in AI Suggestions
                </s-link>
              </div>
            ))}
          </div>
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
          "Text issues use Generate suggestion so you can review before applying to Shopify.",
          "Unknown product facts (like material or fit) use Save and apply so AI never guesses.",
          "Photos, categories, and variant fixes open directly in Shopify Admin.",
        ]}
      />
    </s-page>
  );
}

export const headers: HeadersFunction = (headersArgs) => {
  return boundary.headers(headersArgs);
};
