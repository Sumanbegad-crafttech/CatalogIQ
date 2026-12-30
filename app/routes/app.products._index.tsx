import type { IssueType } from "@prisma/client";
import type { HeadersFunction, LoaderFunctionArgs } from "react-router";
import { Form, useLoaderData, useSearchParams } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { requireShop } from "../services/auth.server";
import {
  getFilteredProducts,
  type IssueFilterPreset,
} from "../services/dashboard.server";

const VALID_FILTERS: IssueFilterPreset[] = [
  "all",
  "with_issues",
  "missing_descriptions",
  "missing_attributes",
  "missing_seo",
  "variant_inconsistencies",
  "image_issues",
];

const VALID_SEVERITIES = new Set<string>(["ALL", "ERROR", "WARNING", "SUGGESTION"]);

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { shop } = await requireShop(request);
  const url = new URL(request.url);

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

  const result = await getFilteredProducts(shop.id, {
    search,
    filter,
    severity,
    page,
    pageSize: 20,
  });

  return {
    ...result,
    search,
    filter,
    severity,
  };
};

function SeverityCountBadge({
  label,
  count,
  bg,
  color,
}: {
  label: string;
  count: number;
  bg: string;
  color: string;
}) {
  if (count === 0) return null;
  return (
    <span
      style={{
        display: "inline-block",
        padding: "2px 7px",
        borderRadius: "10px",
        fontSize: "12px",
        fontWeight: 500,
        background: bg,
        color,
        marginRight: "4px",
      }}
    >
      {count} {label}
    </span>
  );
}

export default function ProductsAuditPage() {
  const { products, totalCount, page, totalPages, search, filter, severity } =
    useLoaderData<typeof loader>();
  const [, setSearchParams] = useSearchParams();

  const goToPage = (nextPage: number) => {
    const params = new URLSearchParams();
    if (search) params.set("q", search);
    if (filter !== "all") params.set("filter", filter);
    if (severity !== "ALL") params.set("severity", severity);
    params.set("page", String(nextPage));
    setSearchParams(params);
  };

  return (
    <s-page heading="Products / Audit">
      <s-section heading="Search & Filter">
        <Form method="get" style={{ display: "flex", gap: "10px", flexWrap: "wrap", alignItems: "center" }}>
          <input
            type="text"
            name="q"
            defaultValue={search}
            placeholder="Search title, type, or vendor..."
            style={{
              padding: "7px 10px",
              borderRadius: "6px",
              border: "1px solid #c9cccf",
              minWidth: "220px",
            }}
          />
          <select
            name="filter"
            defaultValue={filter}
            style={{
              padding: "7px 10px",
              borderRadius: "6px",
              border: "1px solid #c9cccf",
            }}
          >
            <option value="all">All products</option>
            <option value="with_issues">With any open issue</option>
            <option value="missing_descriptions">Missing / short descriptions</option>
            <option value="missing_attributes">Missing attributes / category</option>
            <option value="missing_seo">Missing / long SEO</option>
            <option value="variant_inconsistencies">Variant inconsistencies</option>
            <option value="image_issues">Image / alt text issues</option>
          </select>
          <select
            name="severity"
            defaultValue={severity}
            style={{
              padding: "7px 10px",
              borderRadius: "6px",
              border: "1px solid #c9cccf",
            }}
          >
            <option value="ALL">All severities</option>
            <option value="ERROR">Errors only</option>
            <option value="WARNING">Warnings only</option>
            <option value="SUGGESTION">Suggestions only</option>
          </select>
          <button
            type="submit"
            style={{
              padding: "7px 14px",
              borderRadius: "6px",
              border: "none",
              background: "#1a1a1a",
              color: "#ffffff",
              cursor: "pointer",
            }}
          >
            Apply Filters
          </button>
          <s-link href="/app/products">Reset</s-link>
        </Form>
      </s-section>

      <s-section heading={`Catalog Products (${totalCount})`}>
        {products.length === 0 ? (
          <s-paragraph>
            No products match your current filters. Sync products and run an
            audit from the <s-link href="/app">Dashboard</s-link>.
          </s-paragraph>
        ) : (
          <>
            <div style={{ overflowX: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse" }}>
                <thead>
                  <tr style={{ textAlign: "left", borderBottom: "1px solid #ddd" }}>
                    <th style={{ padding: "10px 8px" }}>Product</th>
                    <th style={{ padding: "10px 8px" }}>Type</th>
                    <th style={{ padding: "10px 8px" }}>Score</th>
                    <th style={{ padding: "10px 8px" }}>Open Issues</th>
                    <th style={{ padding: "10px 8px" }}>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {products.map((product) => (
                    <tr
                      key={product.id}
                      style={{ borderBottom: "1px solid #eee" }}
                    >
                      <td style={{ padding: "10px 8px" }}>
                        <s-link href={`/app/products/${product.id}`}>
                          {product.title}
                        </s-link>
                        <div style={{ fontSize: "12px", color: "#616161" }}>
                          {product.variantCount} variant(s) · {product.imageCount} image(s)
                        </div>
                      </td>
                      <td style={{ padding: "10px 8px" }}>
                        {product.productType ?? "—"}
                      </td>
                      <td style={{ padding: "10px 8px", fontWeight: 600 }}>
                        {product.healthScore !== null
                          ? `${product.healthScore}`
                          : "—"}
                      </td>
                      <td style={{ padding: "10px 8px" }}>
                        {product.totalOpenIssues === 0 ? (
                          <span style={{ color: "#008060", fontSize: "13px" }}>
                            Clean
                          </span>
                        ) : (
                          <>
                            <SeverityCountBadge
                              label="Error"
                              count={product.errorCount}
                              bg="#fee2e2"
                              color="#991b1b"
                            />
                            <SeverityCountBadge
                              label="Warn"
                              count={product.warningCount}
                              bg="#fef3c7"
                              color="#92400e"
                            />
                            <SeverityCountBadge
                              label="Tip"
                              count={product.suggestionCount}
                              bg="#e0f2fe"
                              color="#075985"
                            />
                          </>
                        )}
                      </td>
                      <td style={{ padding: "10px 8px" }}>{product.status}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {totalPages > 1 && (
              <div
                style={{
                  display: "flex",
                  gap: "12px",
                  alignItems: "center",
                  marginTop: "14px",
                }}
              >
                <s-button
                  onClick={() => goToPage(page - 1)}
                  {...(page <= 1 ? { disabled: true } : {})}
                >
                  Previous
                </s-button>
                <span style={{ fontSize: "13px" }}>
                  Page {page} of {totalPages}
                </span>
                <s-button
                  onClick={() => goToPage(page + 1)}
                  {...(page >= totalPages ? { disabled: true } : {})}
                >
                  Next
                </s-button>
              </div>
            )}
          </>
        )}
      </s-section>
    </s-page>
  );
}

export const headers: HeadersFunction = (headersArgs) => {
  return boundary.headers(headersArgs);
};
