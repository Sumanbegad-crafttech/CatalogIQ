import type { HeadersFunction, LoaderFunctionArgs } from "react-router";
import { useLoaderData } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { requireShop } from "../services/auth.server";
import { getCatalogReport } from "../services/reporting.server";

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
      <div style={{ fontSize: "12px", color: "#616161", marginBottom: "4px" }}>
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
      <s-paragraph>
        No completed scans yet. Run an audit from the{" "}
        <s-link href="/app">Dashboard</s-link> to start tracking score trends.
      </s-paragraph>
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
        aria-label="Catalog Health Score Trend"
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
    <s-page heading="Catalog Health Reports">
      <s-section heading="Summary Metrics">
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))",
            gap: "12px",
          }}
        >
          <MetricBox label="Products Scanned" value={report.productsScanned} />
          <MetricBox label="Issues Found (Total)" value={report.issuesFoundTotal} />
          <MetricBox label="Issues Resolved" value={report.issuesResolved} />
          <MetricBox label="Remaining Open" value={report.openIssues} />
          <MetricBox label="AI Generated" value={report.suggestionsGenerated} />
          <MetricBox label="AI Approved" value={report.suggestionsApproved} />
          <MetricBox label="AI Rejected" value={report.suggestionsRejected} />
          <MetricBox label="AI Applied" value={report.suggestionsApplied} />
          <MetricBox
            label="Score (First Scan)"
            value={report.scoreBefore !== null ? `${report.scoreBefore}` : "—"}
          />
          <MetricBox
            label="Score (Latest Scan)"
            value={report.scoreAfter !== null ? `${report.scoreAfter}` : "—"}
          />
          <MetricBox
            label="Score Change"
            value={
              report.scoreDelta !== null
                ? `${report.scoreDelta >= 0 ? "+" : ""}${report.scoreDelta}`
                : "—"
            }
          />
        </div>
        <p style={{ fontSize: "12px", color: "#616161", marginTop: "10px" }}>
          All numbers are computed strictly from stored CatalogIQ records. The
          score follows the documented rule weights in{" "}
          <code>docs/SCORING.md</code> and does not promise search rankings or
          sales outcomes.
        </p>
      </s-section>

      <s-section heading="Catalog Health Score Trend">
        <ScoreTrendChart points={report.scoreTrend} />
      </s-section>

      <s-section heading="Scan History">
        {report.scanHistory.length === 0 ? (
          <s-paragraph>No scans recorded yet.</s-paragraph>
        ) : (
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse" }}>
              <thead>
                <tr style={{ textAlign: "left", borderBottom: "1px solid #ddd" }}>
                  <th style={{ padding: "8px" }}>Date</th>
                  <th style={{ padding: "8px" }}>Status</th>
                  <th style={{ padding: "8px" }}>Processed</th>
                  <th style={{ padding: "8px" }}>Issues Found</th>
                  <th style={{ padding: "8px" }}>Catalog Score</th>
                </tr>
              </thead>
              <tbody>
                {report.scanHistory.map((s) => (
                  <tr key={s.id} style={{ borderBottom: "1px solid #eee" }}>
                    <td style={{ padding: "8px" }}>
                      {new Date(s.date).toLocaleString()}
                    </td>
                    <td style={{ padding: "8px" }}>{s.status}</td>
                    <td style={{ padding: "8px" }}>
                      {s.processedProducts} / {s.totalProducts}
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

      <s-section heading="Shopify Update History">
        {report.updateHistory.length === 0 ? (
          <s-paragraph>No Shopify product updates recorded yet.</s-paragraph>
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
                    <td style={{ padding: "8px" }}>{u.fieldKey}</td>
                    <td style={{ padding: "8px" }}>{u.status}</td>
                    <td style={{ padding: "8px", fontSize: "12px" }}>
                      {u.errorMessage ?? "OK"}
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
