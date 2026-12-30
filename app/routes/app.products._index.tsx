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
  EmptyState,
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
        <div style={{ display: "flex", gap: "var(--ciq-space-2)", flexWrap: "wrap" }}>
          <button
            type="button"
            aria-pressed={view === "product"}
            onClick={() => applyParams({ view: "product", page: "1" })}
            className={`ciq-tab${view === "product" ? " ciq-tab--active" : ""}`}
          >
            By product
          </button>
          <button
            type="button"
            aria-pressed={view === "issue_type"}
            onClick={() => applyParams({ view: "issue_type", page: "1" })}
            className={`ciq-tab${view === "issue_type" ? " ciq-tab--active" : ""}`}
          >
            Group by issue type ({issueGroups.length})
          </button>
        </div>
      </s-section>

      {view === "issue_type" ? (
        <s-section heading="Issues grouped by type">
          {issueGroups.length === 0 ? (
            <EmptyState
              icon="check-circle"
              message="No open issues found across your scanned products."
            />
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: "var(--ciq-space-2)" }}>
              {issueGroups.map((g) => (
                <div
                  key={g.issueCode}
                  className="ciq-issue-row"
                >
                  <div
                    style={{
                      display: "flex",
                      gap: "var(--ciq-space-2)",
                      alignItems: "center",
                      flexWrap: "wrap",
                    }}
                  >
                    <SeverityBadge severity={g.severity} />
                    <strong style={{ color: "var(--ciq-text)", fontSize: "var(--ciq-text-base)" }}>
                      {g.productCount} product{g.productCount === 1 ? "" : "s"} — {g.label}
                    </strong>
                  </div>
                  <div style={{ display: "flex", gap: "var(--ciq-space-2)", alignItems: "center" }}>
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
            <div className="ciq-card">
              <div style={{ marginBottom: "var(--ciq-space-3)" }}>
                <label
                  htmlFor="product-search-input"
                  style={{
                    display: "block",
                    fontSize: "var(--ciq-text-xs)",
                    fontWeight: 500,
                    color: "var(--ciq-text-secondary)",
                    marginBottom: "var(--ciq-space-1)",
                  }}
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
                    padding: "var(--ciq-space-2) var(--ciq-space-3)",
                    borderRadius: "var(--ciq-radius-sm)",
                    border: "1px solid var(--ciq-border-strong)",
                    background: "var(--ciq-surface)",
                    color: "var(--ciq-text)",
                    width: "100%",
                    maxWidth: "360px",
                    fontSize: "var(--ciq-text-base)",
                  }}
                />
              </div>

              <div
                style={{
                  display: "flex",
                  gap: "var(--ciq-space-2)",
                  flexWrap: "wrap",
                  marginBottom: "var(--ciq-space-3)",
                }}
              >
                {FILTER_CHIPS.map((chip) => {
                  const active = filter === chip.id;
                  return (
                    <button
                      key={chip.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => applyParams({ filter: chip.id, page: "1" })}
                      className={`ciq-chip${active ? " ciq-chip--active" : ""}`}
                    >
                      {chip.label}
                    </button>
                  );
                })}
              </div>

              <div
                style={{
                  display: "flex",
                  gap: "var(--ciq-space-2)",
                  flexWrap: "wrap",
                  alignItems: "center",
                }}
              >
                <span
                  style={{
                    fontSize: "var(--ciq-text-xs)",
                    color: "var(--ciq-text-muted)",
                    marginRight: "var(--ciq-space-1)",
                  }}
                >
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
                      className={`ciq-chip${active ? " ciq-chip--active" : ""}`}
                    >
                      {chip.label}
                    </button>
                  );
                })}
                {(search || filter !== "all" || severity !== "ALL") && (
                  <s-link href="/app/products">Clear filters</s-link>
                )}
              </div>
            </div>
          </s-section>

          <s-section heading={`Your products (${totalCount})`}>
            {isLoading ? (
              <SkeletonLines rows={5} />
            ) : products.length === 0 ? (
              <EmptyState
                icon="info"
                message="No products match your search or filters. Try clearing filters or import and scan your catalog from Home."
                actionLabel="Go to Home"
                actionHref="/app"
              />
            ) : (
              <>
                <div className="ciq-card" style={{ padding: 0, overflowX: "auto" }}>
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
                        <th style={{ padding: "var(--ciq-space-3) var(--ciq-space-4)", fontWeight: 600 }}>
                          Product
                        </th>
                        <th style={{ padding: "var(--ciq-space-3) var(--ciq-space-4)", fontWeight: 600 }}>
                          Product data score
                        </th>
                        <th style={{ padding: "var(--ciq-space-3) var(--ciq-space-4)", fontWeight: 600 }}>
                          Issues (click badge to quick-fix)
                        </th>
                        <th style={{ padding: "var(--ciq-space-3) var(--ciq-space-4)", fontWeight: 600 }}>
                          Action
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {products.map((product, idx) => {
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
                          <tr
                            key={product.id}
                            style={{
                              borderBottom:
                                idx === products.length - 1
                                  ? "none"
                                  : "1px solid var(--ciq-border)",
                            }}
                          >
                            <td style={{ padding: "var(--ciq-space-3) var(--ciq-space-4)" }}>
                              <div style={{ fontWeight: 500, color: "var(--ciq-text)" }}>
                                {product.title}
                              </div>
                              <div style={{ fontSize: "var(--ciq-text-xs)", color: "var(--ciq-text-muted)" }}>
                                {product.productType ?? "No type"} · {product.variantCount} variant(s) · {product.imageCount} image(s)
                              </div>
                            </td>
                            <td style={{ padding: "var(--ciq-space-3) var(--ciq-space-4)" }}>
                              <div style={{ fontWeight: 600, color: summary.bandColorVar }}>
                                {product.healthScore !== null
                                  ? `${product.healthScore} · ${summary.label}`
                                  : summary.label}
                              </div>
                              <div style={{ fontSize: "var(--ciq-text-xs)", color: "var(--ciq-text-muted)" }}>
                                {summary.detail}
                              </div>
                            </td>
                            <td style={{ padding: "var(--ciq-space-3) var(--ciq-space-4)" }}>
                              {product.totalOpenIssues === 0 ? (
                                <SeverityBadge severity="CLEAN" />
                              ) : (
                                <div style={{ display: "flex", gap: "var(--ciq-space-1)", flexWrap: "wrap" }}>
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
                            <td style={{ padding: "var(--ciq-space-3) var(--ciq-space-4)" }}>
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
                  <div
                    style={{
                      display: "flex",
                      gap: "var(--ciq-space-3)",
                      alignItems: "center",
                      marginTop: "var(--ciq-space-4)",
                      flexWrap: "wrap",
                    }}
                  >
                    <s-button
                      onClick={() => applyParams({ page: String(page - 1) })}
                      {...(page <= 1 ? { disabled: true } : {})}
                    >
                      Previous
                    </s-button>
                    <span style={{ fontSize: "var(--ciq-text-sm)", color: "var(--ciq-text-secondary)" }}>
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
