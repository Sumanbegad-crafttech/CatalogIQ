import { useEffect, useState } from "react";
import type { IssueType } from "@prisma/client";
import type { HeadersFunction, LoaderFunctionArgs } from "react-router";
import {
  useLoaderData,
  useNavigation,
  useRevalidator,
  useSearchParams,
} from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { requireShop } from "../services/auth.server";
import {
  buildShopifyAdminProductUrl,
  getFilteredProducts,
  type IssueFilterPreset,
} from "../services/dashboard.server";
import {
  getFixActionForIssue,
  getIssuesGroupedByType,
} from "../services/issue-fix.server";
import {
  PageHelpSection,
  SeverityBadge,
  SkeletonLines,
  formatScoreSummary,
} from "../components/ui";
import {
  QuickFixModal,
  type QuickFixIssueItem,
} from "../components/QuickFixModal";

const FILTER_CHIPS: Array<{ id: IssueFilterPreset; label: string }> = [
  { id: "all", label: "All products" },
  { id: "with_issues", label: "Needs attention" },
  { id: "missing_descriptions", label: "Missing description" },
  { id: "missing_attributes", label: "Missing details" },
  { id: "missing_seo", label: "Missing search info" },
  { id: "variant_inconsistencies", label: "Size / color mismatch" },
  { id: "image_issues", label: "Image issues" },
];

const SEVERITY_CHIPS: Array<{ id: IssueType | "ALL"; label: string }> = [
  { id: "ALL", label: "All severities" },
  { id: "ERROR", label: "Errors" },
  { id: "WARNING", label: "Warnings" },
  { id: "SUGGESTION", label: "Suggestions" },
];

const VALID_FILTERS = FILTER_CHIPS.map((c) => c.id);
const VALID_SEVERITIES = new Set<string>(["ALL", "ERROR", "WARNING", "SUGGESTION"]);

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { shop } = await requireShop(request);
  const url = new URL(request.url);

  const view = url.searchParams.get("view") === "issue_type" ? "issue_type" : "product";
  const search = url.searchParams.get("q") ?? "";
  const rawFilter = url.searchParams.get("filter") ?? "all";
  const filter = VALID_FILTERS.includes(rawFilter as IssueFilterPreset)
    ? (rawFilter as IssueFilterPreset)
    : "all";
  const rawSeverity = (url.searchParams.get("severity") ?? "ALL").toUpperCase();
  const severity = VALID_SEVERITIES.has(rawSeverity)
    ? (rawSeverity as IssueType | "ALL")
    : "ALL";
  const page = Math.max(1, Number(url.searchParams.get("page") ?? "1") || 1);

  const [result, issueGroups] = await Promise.all([
    getFilteredProducts(shop.id, {
      search,
      filter,
      severity,
      page,
      pageSize: 20,
    }),
    getIssuesGroupedByType(shop.id),
  ]);

  return {
    view,
    issueGroups,
    products: result.products.map((p) => ({
      ...p,
      adminUrl: buildShopifyAdminProductUrl(shop.shopDomain, p.shopifyProductId),
      openIssues: p.openIssues.map((i) => ({
        ...i,
        fixAction: getFixActionForIssue(i.issueCode, i.fieldKey),
      })),
    })),
    totalCount: result.totalCount,
    page: result.page,
    totalPages: result.totalPages,
    search,
    filter,
    severity,
  };
};

export default function ProductsAndIssuesPage() {
  const {
    view,
    issueGroups,
    products,
    totalCount,
    page,
    totalPages,
    search,
    filter,
    severity,
  } = useLoaderData<typeof loader>();
  const [, setSearchParams] = useSearchParams();
  const navigation = useNavigation();
  const revalidator = useRevalidator();
  const isLoading = navigation.state === "loading";

  const [searchInput, setSearchInput] = useState(search);
  const [quickFixIssue, setQuickFixIssue] = useState<QuickFixIssueItem | null>(null);

  const applyParams = (patch: Record<string, string | null>) => {
    const params = new URLSearchParams();
    const nextView = patch.view !== undefined ? patch.view : view;
    const nextSearch = patch.q !== undefined ? patch.q : search;
    const nextFilter = patch.filter !== undefined ? patch.filter : filter;
    const nextSeverity = patch.severity !== undefined ? patch.severity : severity;
    const nextPage = patch.page !== undefined ? patch.page : "1";

    if (nextView === "issue_type") params.set("view", "issue_type");
    if (nextSearch) params.set("q", nextSearch);
    if (nextFilter && nextFilter !== "all") params.set("filter", nextFilter);
    if (nextSeverity && nextSeverity !== "ALL") params.set("severity", nextSeverity);
    if (nextPage && nextPage !== "1") params.set("page", nextPage);
    setSearchParams(params);
  };

  useEffect(() => {
    if (searchInput === search) return;
    const timer = setTimeout(() => {
      applyParams({ q: searchInput.trim() || null, page: "1" });
    }, 300);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchInput]);

  return (
    <s-page heading="Products and Issues">
      <s-button slot="primary-action" href="/app">
        Back to Home
      </s-button>

      {quickFixIssue && (
        <QuickFixModal
          issue={quickFixIssue}
          onClose={() => setQuickFixIssue(null)}
          onFixed={() => revalidator.revalidate()}
        />
      )}

      <s-section heading="View">
        <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
          <button
            type="button"
            aria-pressed={view === "product"}
            onClick={() => applyParams({ view: "product", page: "1" })}
            style={{
              padding: "7px 14px",
              borderRadius: "6px",
              border: view === "product" ? "1px solid #1a1a1a" : "1px solid #d1d5db",
              background: view === "product" ? "#1a1a1a" : "#ffffff",
              color: view === "product" ? "#ffffff" : "#1f2937",
              fontSize: "13px",
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            By product
          </button>
          <button
            type="button"
            aria-pressed={view === "issue_type"}
            onClick={() => applyParams({ view: "issue_type", page: "1" })}
            style={{
              padding: "7px 14px",
              borderRadius: "6px",
              border: view === "issue_type" ? "1px solid #1a1a1a" : "1px solid #d1d5db",
              background: view === "issue_type" ? "#1a1a1a" : "#ffffff",
              color: view === "issue_type" ? "#ffffff" : "#1f2937",
              fontSize: "13px",
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            Group by issue type ({issueGroups.length})
          </button>
        </div>
      </s-section>

      {view === "issue_type" ? (
        <s-section heading="Issues grouped by type">
          {issueGroups.length === 0 ? (
            <s-box padding="base" borderWidth="base" borderRadius="base" background="subdued">
              <s-paragraph>
                No open issues found across your scanned products.
              </s-paragraph>
            </s-box>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
              {issueGroups.map((g) => (
                <div
                  key={g.issueCode}
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    flexWrap: "wrap",
                    gap: "10px",
                    border: "1px solid #e1e3e5",
                    borderRadius: "8px",
                    padding: "12px 14px",
                    background: "#ffffff",
                  }}
                >
                  <div style={{ display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap" }}>
                    <SeverityBadge severity={g.severity} />
                    <strong>
                      {g.productCount} product{g.productCount === 1 ? "" : "s"} — {g.label}
                    </strong>
                  </div>
                  <div style={{ display: "flex", gap: "8px", alignItems: "center" }}>
                    {g.bulkFields.length > 0 ? (
                      <s-button
                        href={`/app/bulk?fields=${encodeURIComponent(g.bulkFields.join(","))}`}
                      >
                        Fix these products
                      </s-button>
                    ) : (
                      <s-button href={`/app/products?filter=${g.filterPreset}`}>
                        View products
                      </s-button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </s-section>
      ) : (
        <>
          <s-section heading="Find products to fix">
            <div style={{ marginBottom: "12px" }}>
              <label
                htmlFor="product-search-input"
                style={{ display: "block", fontSize: "12px", fontWeight: 500, color: "#4b5563", marginBottom: "4px" }}
              >
                Search by product name, type, or brand
              </label>
              <input
                id="product-search-input"
                type="search"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="e.g. Denim, Tee, Northline..."
                style={{
                  padding: "8px 12px",
                  borderRadius: "6px",
                  border: "1px solid #c9cccf",
                  width: "100%",
                  maxWidth: "360px",
                  fontSize: "14px",
                }}
              />
            </div>

            <div style={{ display: "flex", gap: "6px", flexWrap: "wrap", marginBottom: "10px" }}>
              {FILTER_CHIPS.map((chip) => {
                const active = filter === chip.id;
                return (
                  <button
                    key={chip.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => applyParams({ filter: chip.id, page: "1" })}
                    style={{
                      padding: "6px 12px",
                      borderRadius: "16px",
                      border: active ? "1px solid #1a1a1a" : "1px solid #d1d5db",
                      background: active ? "#1a1a1a" : "#ffffff",
                      color: active ? "#ffffff" : "#1f2937",
                      fontSize: "12px",
                      fontWeight: active ? 600 : 500,
                      cursor: "pointer",
                    }}
                  >
                    {chip.label}
                  </button>
                );
              })}
            </div>

            <div style={{ display: "flex", gap: "6px", flexWrap: "wrap", alignItems: "center" }}>
              <span style={{ fontSize: "12px", color: "#6b7280", marginRight: "4px" }}>
                Severity:
              </span>
              {SEVERITY_CHIPS.map((chip) => {
                const active = severity === chip.id;
                return (
                  <button
                    key={chip.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => applyParams({ severity: chip.id, page: "1" })}
                    style={{
                      padding: "4px 10px",
                      borderRadius: "14px",
                      border: active ? "1px solid #1a1a1a" : "1px solid #d1d5db",
                      background: active ? "#1a1a1a" : "#f9fafb",
                      color: active ? "#ffffff" : "#374151",
                      fontSize: "12px",
                      cursor: "pointer",
                    }}
                  >
                    {chip.label}
                  </button>
                );
              })}
              {(search || filter !== "all" || severity !== "ALL") && (
                <s-link href="/app/products">Clear filters</s-link>
              )}
            </div>
          </s-section>

          <s-section heading={`Your products (${totalCount})`}>
            {isLoading ? (
              <SkeletonLines rows={5} />
            ) : products.length === 0 ? (
              <s-box padding="base" borderWidth="base" borderRadius="base" background="subdued">
                <s-paragraph>
                  No products match your search or filters. Try clearing filters or{" "}
                  <s-link href="/app">import and scan your catalog from Home</s-link>.
                </s-paragraph>
              </s-box>
            ) : (
              <>
                <div style={{ overflowX: "auto" }}>
                  <table style={{ width: "100%", borderCollapse: "collapse" }}>
                    <thead>
                      <tr style={{ textAlign: "left", borderBottom: "1px solid #ddd" }}>
                        <th style={{ padding: "10px 8px" }}>Product</th>
                        <th style={{ padding: "10px 8px" }}>Product data score</th>
                        <th style={{ padding: "10px 8px" }}>Issues (click badge to quick-fix)</th>
                        <th style={{ padding: "10px 8px" }}>Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {products.map((product) => {
                        const summary = formatScoreSummary(
                          product.healthScore,
                          product.totalOpenIssues,
                        );
                        const openQuickFix = (sev: IssueType) => {
                          const target = product.openIssues.find(
                            (i) => i.issueType === sev,
                          );
                          if (!target) return;
                          setQuickFixIssue({
                            id: target.id,
                            productId: product.id,
                            productTitle: product.title,
                            adminUrl: product.adminUrl,
                            issueCode: target.issueCode,
                            fieldKey: target.fieldKey,
                            severity: target.issueType,
                            message: target.message,
                            whyFlagged: target.whyFlagged,
                            actionKind: target.fixAction.kind,
                            instruction: target.fixAction.instruction,
                          });
                        };

                        return (
                          <tr key={product.id} style={{ borderBottom: "1px solid #eee" }}>
                            <td style={{ padding: "10px 8px" }}>
                              <div style={{ fontWeight: 500 }}>{product.title}</div>
                              <div style={{ fontSize: "12px", color: "#6b7280" }}>
                                {product.productType ?? "No type"} · {product.variantCount} variant(s) · {product.imageCount} image(s)
                              </div>
                            </td>
                            <td style={{ padding: "10px 8px" }}>
                              <div style={{ fontWeight: 600, color: summary.bandColorVar }}>
                                {product.healthScore !== null
                                  ? `${product.healthScore} · ${summary.label}`
                                  : summary.label}
                              </div>
                              <div style={{ fontSize: "12px", color: "#6b7280" }}>
                                {summary.detail}
                              </div>
                            </td>
                            <td style={{ padding: "10px 8px" }}>
                              {product.totalOpenIssues === 0 ? (
                                <SeverityBadge severity="CLEAN" />
                              ) : (
                                <div style={{ display: "flex", gap: "4px", flexWrap: "wrap" }}>
                                  {product.errorCount > 0 && (
                                    <button
                                      type="button"
                                      onClick={() => openQuickFix("ERROR")}
                                      style={{ border: "none", background: "transparent", padding: 0, cursor: "pointer" }}
                                      title="Quick-fix error without leaving this list"
                                    >
                                      <SeverityBadge severity="ERROR" count={product.errorCount} />
                                    </button>
                                  )}
                                  {product.warningCount > 0 && (
                                    <button
                                      type="button"
                                      onClick={() => openQuickFix("WARNING")}
                                      style={{ border: "none", background: "transparent", padding: 0, cursor: "pointer" }}
                                      title="Quick-fix warning without leaving this list"
                                    >
                                      <SeverityBadge severity="WARNING" count={product.warningCount} />
                                    </button>
                                  )}
                                  {product.suggestionCount > 0 && (
                                    <button
                                      type="button"
                                      onClick={() => openQuickFix("SUGGESTION")}
                                      style={{ border: "none", background: "transparent", padding: 0, cursor: "pointer" }}
                                      title="Quick-fix suggestion without leaving this list"
                                    >
                                      <SeverityBadge severity="SUGGESTION" count={product.suggestionCount} />
                                    </button>
                                  )}
                                </div>
                              )}
                            </td>
                            <td style={{ padding: "10px 8px" }}>
                              <s-link href={`/app/products/${product.id}#fix-panel`}>
                                {product.totalOpenIssues > 0 ? "Fix issues" : "View"}
                              </s-link>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {totalPages > 1 && (
                  <div style={{ display: "flex", gap: "12px", alignItems: "center", marginTop: "14px", flexWrap: "wrap" }}>
                    <s-button
                      onClick={() => applyParams({ page: String(page - 1) })}
                      {...(page <= 1 ? { disabled: true } : {})}
                    >
                      Previous
                    </s-button>
                    <span style={{ fontSize: "13px" }}>
                      Page {page} of {totalPages}
                    </span>
                    <s-button
                      onClick={() => applyParams({ page: String(page + 1) })}
                      {...(page >= totalPages ? { disabled: true } : {})}
                    >
                      Next
                    </s-button>
                  </div>
                )}
              </>
            )}
          </s-section>
        </>
      )}

      <PageHelpSection
        items={[
          "Click any issue badge on a row to quick-fix it right here without leaving the list.",
          "Switch to Group by issue type to fix the same gap across many products in bulk.",
          "Click Fix issues to open the full product Fix panel with every issue grouped by severity.",
        ]}
      />
    </s-page>
  );
}

export const headers: HeadersFunction = (headersArgs) => {
  return boundary.headers(headersArgs);
};
