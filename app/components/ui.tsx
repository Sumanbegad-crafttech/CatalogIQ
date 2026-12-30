import { useEffect } from "react";
import type { IssueType, JobStatus, UpdateStatus } from "@prisma/client";

const FIELD_LABELS: Record<string, string> = {
  title: "Title",
  description: "Description",
  highlights: "Highlights",
  seoTitle: "Search title",
  seoDescription: "Search description",
  seo: "Search metadata",
  tags: "Tags",
  color: "Color",
  material: "Material",
  fit: "Fit",
  pattern: "Pattern",
  images: "Images",
  imageAltText: "Image alt text",
  category: "Category",
  productType: "Product type",
  variants: "Variants",
  size: "Size",
};

export function formatFieldLabel(fieldKey: string): string {
  return FIELD_LABELS[fieldKey] ?? fieldKey;
}

export function formatJobType(type: string): string {
  switch (type) {
    case "PRODUCT_IMPORT":
      return "Importing products";
    case "CATALOG_AUDIT":
      return "Scanning catalog";
    case "AI_ENRICHMENT":
      return "Creating AI drafts";
    case "BULK_UPDATE":
      return "Updating Shopify products";
    default:
      return type;
  }
}

export function formatJobStatus(status: JobStatus | string): {
  label: string;
  variant: "info" | "success" | "warning" | "critical" | "neutral";
} {
  switch (status) {
    case "QUEUED":
    case "RUNNING":
      return { label: status === "QUEUED" ? "Queued" : "In progress", variant: "info" };
    case "COMPLETED":
      return { label: "Done", variant: "success" };
    case "COMPLETED_WITH_ERRORS":
      return { label: "Done with issues", variant: "warning" };
    case "FAILED":
      return { label: "Needs attention", variant: "critical" };
    case "CANCELLED":
      return { label: "Cancelled", variant: "neutral" };
    default:
      return { label: status, variant: "neutral" };
  }
}

export function formatScoreSummary(
  score: number | null,
  openIssueCount: number,
): {
  label: "Good" | "Needs work" | "Poor" | "Not scanned";
  detail: string;
  bandColorVar: string;
} {
  if (score === null) {
    return {
      label: "Not scanned",
      detail: "Run a scan to score",
      bandColorVar: "var(--ciq-text-muted)",
    };
  }
  if (score >= 85) {
    return {
      label: "Good",
      detail: openIssueCount === 0 ? "No open issues" : `${openIssueCount} minor issue${openIssueCount === 1 ? "" : "s"}`,
      bandColorVar: "var(--ciq-score-good)",
    };
  }
  if (score >= 60) {
    return {
      label: "Needs work",
      detail: `${openIssueCount} issue${openIssueCount === 1 ? "" : "s"}`,
      bandColorVar: "var(--ciq-score-warn)",
    };
  }
  return {
    label: "Poor",
    detail: `${openIssueCount} issue${openIssueCount === 1 ? "" : "s"}`,
    bandColorVar: "var(--ciq-score-poor)",
  };
}

/**
 * Clean circular SVG gauge showing product data score with visible text label
 * and accessible role="img" + aria-label (never relies on color alone).
 */
export function ScoreGauge({
  score,
  openIssueCount = 0,
  size = 76,
  helpHref = "/app/reports",
  label = "Product data score",
}: {
  score: number | null;
  openIssueCount?: number;
  size?: number;
  helpHref?: string;
  label?: string;
}) {
  const summary = formatScoreSummary(score, openIssueCount);
  const clamped = score === null ? 0 : Math.max(0, Math.min(100, score));
  const strokeWidth = 7;
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference - (clamped / 100) * circumference;

  const ariaLabel =
    score === null
      ? `${label}: Not scanned yet`
      : `${label} ${Math.round(clamped)} out of 100, ${summary.label}`;

  return (
    <div className="ciq-gauge-wrap">
      <svg
        width={size}
        height={size}
        viewBox={`0 0 ${size} ${size}`}
        role="img"
        aria-label={ariaLabel}
      >
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="var(--ciq-score-track)"
          strokeWidth={strokeWidth}
        />
        {score !== null && (
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke={summary.bandColorVar}
            strokeWidth={strokeWidth}
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={dashOffset}
            transform={`rotate(-90 ${size / 2} ${size / 2})`}
          />
        )}
        <text
          x="50%"
          y="53%"
          textAnchor="middle"
          dominantBaseline="middle"
          fill="var(--ciq-text)"
          fontSize={size >= 72 ? "18" : "14"}
          fontWeight="650"
          style={{ fontVariantNumeric: "tabular-nums" }}
        >
          {score === null ? "—" : Math.round(clamped)}
        </text>
      </svg>
      <div className="ciq-gauge-meta">
        <span className="ciq-gauge-label">{summary.label}</span>
        <span className="ciq-gauge-detail">{summary.detail}</span>
        {helpHref && (
          <s-link href={helpHref}>What is this?</s-link>
        )}
      </div>
    </div>
  );
}

export function StatTile({
  label,
  value,
  hint,
}: {
  label: string;
  value: string | number;
  hint?: string;
}) {
  return (
    <div className="ciq-stat-tile">
      <div className="ciq-stat-value">{value}</div>
      <div className="ciq-stat-label">{label}</div>
      {hint && <div className="ciq-stat-hint">{hint}</div>}
    </div>
  );
}

export function EmptyState({
  icon = "info",
  message,
  actionLabel,
  actionHref,
  onAction,
}: {
  icon?: "info" | "check-circle" | "alert-circle" | "alert-triangle";
  message: string;
  actionLabel?: string;
  actionHref?: string;
  onAction?: () => void;
}) {
  return (
    <div className="ciq-empty-state">
      <s-icon type={icon} tone="neutral" size="base" />
      <p className="ciq-empty-text">{message}</p>
      {actionLabel && actionHref && (
        <s-button href={actionHref}>{actionLabel}</s-button>
      )}
      {actionLabel && !actionHref && onAction && (
        <s-button onClick={onAction}>{actionLabel}</s-button>
      )}
    </div>
  );
}

export function IssueRow({
  severity,
  fieldLabel,
  message,
  reason,
  action,
}: {
  severity: IssueType;
  fieldLabel: string;
  message: string;
  reason: string;
  action: React.ReactNode;
}) {
  return (
    <div className="ciq-issue-row">
      <div style={{ maxWidth: "560px" }}>
        <div
          style={{
            display: "flex",
            gap: "var(--ciq-space-2)",
            alignItems: "center",
            flexWrap: "wrap",
            marginBottom: "2px",
          }}
        >
          <SeverityBadge severity={severity} />
          <strong style={{ fontSize: "var(--ciq-text-sm)", color: "var(--ciq-text)" }}>
            {fieldLabel}
          </strong>
        </div>
        <p className="ciq-issue-title">{message}</p>
        <p className="ciq-issue-reason">Why it matters: {reason}</p>
      </div>
      <div>{action}</div>
    </div>
  );
}

/**
 * Accessible severity badge using Polaris icons + text (never color alone, no emoji).
 */
export function SeverityBadge({
  severity,
  count,
}: {
  severity: IssueType | "CLEAN";
  count?: number;
}) {
  const config =
    severity === "ERROR"
      ? {
          icon: "alert-circle" as const,
          tone: "critical" as const,
          className: "ciq-badge ciq-badge--critical",
          text: count !== undefined ? `${count} Error${count === 1 ? "" : "s"}` : "Error",
        }
      : severity === "WARNING"
        ? {
            icon: "alert-triangle" as const,
            tone: "warning" as const,
            className: "ciq-badge ciq-badge--warning",
            text: count !== undefined ? `${count} Warning${count === 1 ? "" : "s"}` : "Warning",
          }
        : severity === "SUGGESTION"
          ? {
              icon: "info" as const,
              tone: "info" as const,
              className: "ciq-badge ciq-badge--info",
              text: count !== undefined ? `${count} Tip${count === 1 ? "" : "s"}` : "Suggestion",
            }
          : {
              icon: "check-circle" as const,
              tone: "success" as const,
              className: "ciq-badge ciq-badge--success",
              text: "Good",
            };

  return (
    <span className={config.className}>
      <s-icon type={config.icon} tone={config.tone} size="small" />
      {config.text}
    </span>
  );
}

export function JobStatusBadge({ status }: { status: JobStatus | string }) {
  const info = formatJobStatus(status);
  return (
    <span className={`ciq-badge ciq-badge--${info.variant}`}>
      {info.label}
    </span>
  );
}

export function UpdateStatusBadge({ status }: { status: UpdateStatus | string }) {
  const map: Record<string, { label: string; variant: "success" | "critical" | "neutral" }> = {
    SUCCESS: { label: "Applied", variant: "success" },
    FAILED: { label: "Needs retry", variant: "critical" },
    REVERTED: { label: "Reverted", variant: "neutral" },
  };
  const info = map[status] ?? { label: status, variant: "neutral" };
  return (
    <span className={`ciq-badge ciq-badge--${info.variant}`}>
      {info.label}
    </span>
  );
}

export function SkeletonLines({ rows = 3 }: { rows?: number }) {
  return (
    <div
      aria-busy="true"
      aria-label="Loading content"
      className="ciq-skeleton-stack"
    >
      {Array.from({ length: rows }).map((_, i) => (
        <div
          key={i}
          className="ciq-skeleton-line"
          style={{ width: i === rows - 1 ? "65%" : "100%" }}
        />
      ))}
    </div>
  );
}

export function ConfirmModal({
  title,
  description,
  confirmLabel,
  onConfirm,
  onCancel,
  children,
}: {
  title: string;
  description: string;
  confirmLabel: string;
  onConfirm: () => void;
  onCancel: () => void;
  children?: React.ReactNode;
}) {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCancel();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onCancel]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      className="ciq-modal-backdrop"
    >
      <div className="ciq-modal-panel">
        <h2 style={{ margin: "0 0 8px 0", fontSize: "18px", color: "var(--ciq-text)" }}>
          {title}
        </h2>
        <p style={{ margin: "0 0 14px 0", fontSize: "var(--ciq-text-sm)", color: "var(--ciq-text-secondary)" }}>
          {description}
        </p>
        {children}
        <div
          style={{
            display: "flex",
            gap: "var(--ciq-space-2)",
            justifyContent: "flex-end",
            marginTop: "var(--ciq-space-4)",
            flexWrap: "wrap",
          }}
        >
          <s-button variant="tertiary" onClick={onCancel}>
            Cancel
          </s-button>
          <s-button variant="primary" onClick={onConfirm}>
            {confirmLabel}
          </s-button>
        </div>
      </div>
    </div>
  );
}

export function PageHelpSection({
  title = "Need help?",
  items,
}: {
  title?: string;
  items: string[];
}) {
  return (
    <s-section heading={title}>
      <s-unordered-list>
        {items.map((item, idx) => (
          <s-list-item key={idx}>{item}</s-list-item>
        ))}
      </s-unordered-list>
    </s-section>
  );
}
