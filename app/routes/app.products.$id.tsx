import type { HeadersFunction, LoaderFunctionArgs } from "react-router";
import { useLoaderData } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { requireShop } from "../services/auth.server";
import {
  buildShopifyAdminProductUrl,
  getProductDetailForShop,
} from "../services/dashboard.server";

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
    },
  };
};

function severityStyles(severity: string) {
  if (severity === "ERROR") return { bg: "#fee2e2", color: "#991b1b" };
  if (severity === "WARNING") return { bg: "#fef3c7", color: "#92400e" };
  return { bg: "#e0f2fe", color: "#075985" };
}

export default function ProductDetailPage() {
  const { product, adminUrl } = useLoaderData<typeof loader>();

  return (
    <s-page heading={product.title}>
      <s-link slot="breadcrumb-actions" href="/app/products">
        Products / Audit
      </s-link>
      {adminUrl && (
        <s-button slot="primary-action" href={adminUrl} target="_blank">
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
