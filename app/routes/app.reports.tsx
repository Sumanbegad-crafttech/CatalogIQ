import type { HeadersFunction, LoaderFunctionArgs } from "react-router";
import { useLoaderData } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { requireShop } from "../services/auth.server";
import { getCatalogReport } from "../services/reporting.server";
import {
  EmptyState,
  JobStatusBadge,
  PageHelpSection,
  StatTile,
  UpdateStatusBadge,
  formatFieldLabel,
} from "../components/ui";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { shop } = await requireShop(request);
  const report = await getCatalogReport(shop.id);
  return { report };
};

function ScoreTrendChart({
  points,
}: {
  points: Array<{ scanId: string; date: string; score: number }>;
}) {
  if (points.length === 0) {
    return (
      <EmptyState
        icon="info"
        message="No scans completed yet. Run your first scan on Home to start tracking your product data score over time."
        actionLabel="Go to Home"
        actionHref="/app"
      />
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
    <div style={{ width: "100%", overflowX: "auto" }}>
      <svg
        width="100%"
        viewBox={`0 0 ${width} ${height}`}
        style={{ display: "block", width: "100%" }}
        role="img"
        aria-label="Product data score trend over time"
      >
        <line x1={pad} y1={pad} x2={width - pad} y2={pad} stroke="var(--ciq-border)" strokeDasharray="4" />
        <line x1={pad} y1={height / 2} x2={width - pad} y2={height / 2} stroke="var(--ciq-border)" strokeDasharray="4" />
        <line x1={pad} y1={height - pad} x2={width - pad} y2={height - pad} stroke="var(--ciq-border-strong)" />
        {points.length > 1 && (
          <polyline fill="none" stroke="var(--ciq-accent)" strokeWidth="2.5" points={polyline} />
        )}
        {points.map((pt, i) => {
          const x = pad + i * stepX;
          const y = height - pad - (Math.max(0, Math.min(100, pt.score)) / 100) * (height - pad * 2);
          return (
            <g key={pt.scanId}>
              <circle cx={x} cy={y} r="4" fill="var(--ciq-accent)" />
              <text x={x} y={y - 8} textAnchor="middle" fontSize="10" fill="var(--ciq-text)">
                {pt.score}
              </text>
            </g>
          );
        })}
        <text x={4} y={pad + 4} fontSize="10" fill="var(--ciq-text-muted)">100</text>
        <text x={10} y={height / 2 + 4} fontSize="10" fill="var(--ciq-text-muted)">50</text>
        <text x={14} y={height - pad + 4} fontSize="10" fill="var(--ciq-text-muted)">0</text>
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

      <s-section heading="Catalog health">
        <div className="ciq-stat-grid--4">
          <StatTile label="Products scanned" value={report.productsScanned} />
          <StatTile label="Issues found" value={report.issuesFoundTotal} />
          <StatTile label="Issues fixed" value={report.issuesResolved} />
          <StatTile label="Still open" value={report.openIssues} />
        </div>
      </s-section>

      <s-section heading="AI work">
        <div className="ciq-stat-grid--4">
          <StatTile label="AI drafts created" value={report.suggestionsGenerated} />
          <StatTile label="Approved" value={report.suggestionsApproved} />
          <StatTile label="Rejected" value={report.suggestionsRejected} />
          <StatTile label="Applied to Shopify" value={report.suggestionsApplied} />
        </div>
      </s-section>

      <s-section heading="Score">
        <div className="ciq-stat-grid--3">
          <StatTile
            label="First scan score"
            value={report.scoreBefore !== null ? `${report.scoreBefore}` : "—"}
          />
          <StatTile
            label="Latest score"
            value={report.scoreAfter !== null ? `${report.scoreAfter}` : "—"}
          />
          <StatTile
            label="Score change"
            value={
              report.scoreDelta !== null
                ? `${report.scoreDelta >= 0 ? "+" : ""}${report.scoreDelta}`
                : "—"
            }
          />
        </div>
        <p style={{ fontSize: "var(--ciq-text-xs)", color: "var(--ciq-text-muted)", marginTop: "var(--ciq-space-3)" }}>
          All numbers come directly from your saved CatalogIQ activity. The
          product data score reflects completeness only — it does not guarantee
          search rankings or sales.
        </p>
      </s-section>

      <s-section heading="Product data score over time">
        <p style={{ fontSize: "var(--ciq-text-sm)", color: "var(--ciq-text-secondary)", margin: "0 0 var(--ciq-space-3) 0" }}>
          Compares your first scan score to each new scan as you fix missing product details.
        </p>
        <ScoreTrendChart points={report.scoreTrend} />
      </s-section>

      <s-section heading="Scan history">
        {report.scanHistory.length === 0 ? (
          <EmptyState
            icon="info"
            message="No scans yet. Go to Home to run your first scan."
            actionLabel="Go to Home"
            actionHref="/app"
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
                  <th style={{ padding: "var(--ciq-space-2) var(--ciq-space-3)", fontWeight: 600 }}>Status</th>
                  <th style={{ padding: "var(--ciq-space-2) var(--ciq-space-3)", fontWeight: 600 }}>Products checked</th>
                  <th style={{ padding: "var(--ciq-space-2) var(--ciq-space-3)", fontWeight: 600 }}>Issues found</th>
                  <th style={{ padding: "var(--ciq-space-2) 0 var(--ciq-space-2) var(--ciq-space-3)", fontWeight: 600 }}>Score</th>
                </tr>
              </thead>
              <tbody>
                {report.scanHistory.map((s, idx) => (
                  <tr
                    key={s.id}
                    style={{
                      borderBottom:
                        idx === report.scanHistory.length - 1
                          ? "none"
                          : "1px solid var(--ciq-border)",
                    }}
                  >
                    <td style={{ padding: "var(--ciq-space-3) var(--ciq-space-3) var(--ciq-space-3) 0", color: "var(--ciq-text-secondary)", fontSize: "var(--ciq-text-sm)" }}>
                      {new Date(s.date).toLocaleString()}
                    </td>
                    <td style={{ padding: "var(--ciq-space-3)" }}>
                      <JobStatusBadge status={s.status} />
                    </td>
                    <td style={{ padding: "var(--ciq-space-3)", color: "var(--ciq-text)" }}>
                      {s.processedProducts} of {s.totalProducts}
                    </td>
                    <td style={{ padding: "var(--ciq-space-3)", color: "var(--ciq-text)" }}>
                      {s.issuesFound}
                    </td>
                    <td style={{ padding: "var(--ciq-space-3) 0 var(--ciq-space-3) var(--ciq-space-3)", color: "var(--ciq-text)", fontWeight: 600 }}>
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
          <EmptyState
            icon="info"
            message="No Shopify updates yet. Review and apply approved changes in AI Suggestions."
            actionLabel="Open AI Suggestions"
            actionHref="/app/suggestions?tab=approved"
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
                {report.updateHistory.map((u, idx) => (
                  <tr
                    key={u.id}
                    style={{
                      borderBottom:
                        idx === report.updateHistory.length - 1
                          ? "none"
                          : "1px solid var(--ciq-border)",
                    }}
                  >
                    <td style={{ padding: "var(--ciq-space-3) var(--ciq-space-3) var(--ciq-space-3) 0", color: "var(--ciq-text-secondary)", fontSize: "var(--ciq-text-sm)" }}>
                      {new Date(u.date).toLocaleString()}
                    </td>
                    <td style={{ padding: "var(--ciq-space-3)", color: "var(--ciq-text)", fontWeight: 500 }}>
                      {u.productTitle}
                    </td>
                    <td style={{ padding: "var(--ciq-space-3)", color: "var(--ciq-text-secondary)" }}>
                      {formatFieldLabel(u.fieldKey)}
                    </td>
                    <td style={{ padding: "var(--ciq-space-3)" }}>
                      <UpdateStatusBadge status={u.status} />
                    </td>
                    <td
                      style={{
                        padding: "var(--ciq-space-3) 0 var(--ciq-space-3) var(--ciq-space-3)",
                        fontSize: "var(--ciq-text-xs)",
                        color: u.errorMessage ? "var(--ciq-critical)" : "var(--ciq-text-muted)",
                      }}
                    >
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
