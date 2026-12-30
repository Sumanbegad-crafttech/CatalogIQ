import type { HeadersFunction, LoaderFunctionArgs } from "react-router";
import { useLoaderData } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { requireShop } from "../services/auth.server";
import { getCatalogReport } from "../services/reporting.server";
import {
  JobStatusBadge,
  PageHelpSection,
  UpdateStatusBadge,
  formatFieldLabel,
} from "../components/ui";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { shop } = await requireShop(request);
  const report = await getCatalogReport(shop.id);
  return { report };
};

function MetricBox({ label, value }: { label: string; value: string | number }) {
  return (
    <div
      style={{
        border: "1px solid #e1e3e5",
        borderRadius: "8px",
        padding: "12px 14px",
        background: "#ffffff",
      }}
    >
      <div style={{ fontSize: "12px", color: "#4b5563", marginBottom: "4px" }}>
        {label}
      </div>
      <div style={{ fontSize: "20px", fontWeight: 600, color: "#1a1a1a" }}>
        {value}
      </div>
    </div>
  );
}

function ScoreTrendChart({
  points,
}: {
  points: Array<{ scanId: string; date: string; score: number }>;
}) {
  if (points.length === 0) {
    return (
      <s-box padding="base" borderWidth="base" borderRadius="base" background="subdued">
        <s-paragraph>
          No scans completed yet. <s-link href="/app">Run your first scan on Home</s-link>{" "}
          to start tracking your product data score over time.
        </s-paragraph>
      </s-box>
    );
  }

  const width = 620;
  const height = 160;
  const pad = 24;
  const stepX =
    points.length > 1 ? (width - pad * 2) / (points.length - 1) : 0;

  const polyline = points
    .map((pt, i) => {
      const x = pad + i * stepX;
      const y = height - pad - (Math.max(0, Math.min(100, pt.score)) / 100) * (height - pad * 2);
      return `${x},${y}`;
    })
    .join(" ");

  return (
    <div style={{ overflowX: "auto" }}>
      <svg
        width="100%"
        viewBox={`0 0 ${width} ${height}`}
        style={{ maxWidth: `${width}px`, background: "#f9fafb", borderRadius: "8px", border: "1px solid #e5e7eb" }}
        role="img"
        aria-label="Product data score trend over time"
      >
        <line x1={pad} y1={pad} x2={width - pad} y2={pad} stroke="#e5e7eb" strokeDasharray="4" />
        <line x1={pad} y1={height / 2} x2={width - pad} y2={height / 2} stroke="#e5e7eb" strokeDasharray="4" />
        <line x1={pad} y1={height - pad} x2={width - pad} y2={height - pad} stroke="#d1d5db" />
        {points.length > 1 && (
          <polyline fill="none" stroke="#008060" strokeWidth="2.5" points={polyline} />
        )}
        {points.map((pt, i) => {
          const x = pad + i * stepX;
          const y = height - pad - (Math.max(0, Math.min(100, pt.score)) / 100) * (height - pad * 2);
          return (
            <g key={pt.scanId}>
              <circle cx={x} cy={y} r="4" fill="#008060" />
              <text x={x} y={y - 8} textAnchor="middle" fontSize="10" fill="#1a1a1a">
                {pt.score}
              </text>
            </g>
          );
        })}
        <text x={4} y={pad + 4} fontSize="10" fill="#6b7280">100</text>
        <text x={10} y={height / 2 + 4} fontSize="10" fill="#6b7280">50</text>
        <text x={14} y={height - pad + 4} fontSize="10" fill="#6b7280">0</text>
      </svg>
    </div>
  );
}

export default function ReportsPage() {
  const { report } = useLoaderData<typeof loader>();

  return (
    <s-page heading="Reports">
      <s-button slot="primary-action" href="/app/products?filter=with_issues">
        Fix issues
      </s-button>

      <s-section heading="Catalog summary">
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))",
            gap: "12px",
          }}
        >
          <MetricBox label="Products scanned" value={report.productsScanned} />
          <MetricBox label="Issues found" value={report.issuesFoundTotal} />
          <MetricBox label="Issues fixed" value={report.issuesResolved} />
          <MetricBox label="Still open" value={report.openIssues} />
          <MetricBox label="AI drafts created" value={report.suggestionsGenerated} />
          <MetricBox label="Approved" value={report.suggestionsApproved} />
          <MetricBox label="Rejected" value={report.suggestionsRejected} />
          <MetricBox label="Applied to Shopify" value={report.suggestionsApplied} />
          <MetricBox
            label="First scan score"
            value={report.scoreBefore !== null ? `${report.scoreBefore}` : "—"}
          />
          <MetricBox
            label="Latest score"
            value={report.scoreAfter !== null ? `${report.scoreAfter}` : "—"}
          />
          <MetricBox
            label="Score change"
            value={
              report.scoreDelta !== null
                ? `${report.scoreDelta >= 0 ? "+" : ""}${report.scoreDelta}`
                : "—"
            }
          />
        </div>
        <p style={{ fontSize: "12px", color: "#4b5563", marginTop: "10px" }}>
          All numbers come directly from your saved CatalogIQ activity. The
          product data score reflects completeness only — it does not guarantee
          search rankings or sales.
        </p>
      </s-section>

      <s-section heading="Product data score over time">
        <p style={{ fontSize: "13px", color: "#4b5563", margin: "0 0 10px 0" }}>
          Compares your first scan score to each new scan as you fix missing product details.
        </p>
        <ScoreTrendChart points={report.scoreTrend} />
      </s-section>

      <s-section heading="Scan history">
        {report.scanHistory.length === 0 ? (
          <s-box padding="base" borderWidth="base" borderRadius="base" background="subdued">
            <s-paragraph>
              No scans yet. <s-link href="/app">Go to Home</s-link> to run your
              first scan.
            </s-paragraph>
          </s-box>
        ) : (
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse" }}>
              <thead>
                <tr style={{ textAlign: "left", borderBottom: "1px solid #ddd" }}>
                  <th style={{ padding: "8px" }}>Date</th>
                  <th style={{ padding: "8px" }}>Status</th>
                  <th style={{ padding: "8px" }}>Products checked</th>
                  <th style={{ padding: "8px" }}>Issues found</th>
                  <th style={{ padding: "8px" }}>Score</th>
                </tr>
              </thead>
              <tbody>
                {report.scanHistory.map((s) => (
                  <tr key={s.id} style={{ borderBottom: "1px solid #eee" }}>
                    <td style={{ padding: "8px" }}>
                      {new Date(s.date).toLocaleString()}
                    </td>
                    <td style={{ padding: "8px" }}>
                      <JobStatusBadge status={s.status} />
                    </td>
                    <td style={{ padding: "8px" }}>
                      {s.processedProducts} of {s.totalProducts}
                    </td>
                    <td style={{ padding: "8px" }}>{s.issuesFound}</td>
                    <td style={{ padding: "8px" }}>
                      {s.catalogScore !== null ? s.catalogScore : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </s-section>

      <s-section heading="Shopify update history">
        {report.updateHistory.length === 0 ? (
          <s-box padding="base" borderWidth="base" borderRadius="base" background="subdued">
            <s-paragraph>
              No Shopify updates yet. Review and apply approved changes in{" "}
              <s-link href="/app/suggestions?tab=approved">AI Suggestions</s-link>.
            </s-paragraph>
          </s-box>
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
                {report.updateHistory.map((u) => (
                  <tr key={u.id} style={{ borderBottom: "1px solid #eee" }}>
                    <td style={{ padding: "8px" }}>
                      {new Date(u.date).toLocaleString()}
                    </td>
                    <td style={{ padding: "8px" }}>{u.productTitle}</td>
                    <td style={{ padding: "8px" }}>{formatFieldLabel(u.fieldKey)}</td>
                    <td style={{ padding: "8px" }}>
                      <UpdateStatusBadge status={u.status} />
                    </td>
                    <td style={{ padding: "8px", fontSize: "12px", color: u.errorMessage ? "#991b1b" : "#4b5563" }}>
                      {u.errorMessage ?? "Updated successfully"}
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
          "Scan your catalog again after fixing issues to see your updated score on the chart.",
          "Every applied change is logged under Shopify update history.",
        ]}
      />
    </s-page>
  );
}

export const headers: HeadersFunction = (headersArgs) => {
  return boundary.headers(headersArgs);
};
