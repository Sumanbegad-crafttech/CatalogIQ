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
  bg: string;
  color: string;
} {
  switch (status) {
    case "QUEUED":
      return { label: "Queued", bg: "#e0f2fe", color: "#075985" };
    case "RUNNING":
      return { label: "In progress", bg: "#e0f2fe", color: "#075985" };
    case "COMPLETED":
      return { label: "Done", bg: "#d1fae5", color: "#065f46" };
    case "COMPLETED_WITH_ERRORS":
      return { label: "Done with issues", bg: "#fef3c7", color: "#92400e" };
    case "FAILED":
      return { label: "Needs attention", bg: "#fee2e2", color: "#991b1b" };
    case "CANCELLED":
      return { label: "Cancelled", bg: "#f3f4f6", color: "#4b5563" };
    default:
      return { label: status, bg: "#f3f4f6", color: "#374151" };
  }
}

export function formatScoreSummary(
  score: number | null,
  openIssueCount: number,
): { label: string; detail: string; color: string } {
  if (score === null) {
    return { label: "Not scanned", detail: "Run a scan to score", color: "#6b7280" };
  }
  if (openIssueCount === 0 || score >= 95) {
    return {
      label: "Store-ready",
      detail: openIssueCount === 0 ? "No issues" : `${openIssueCount} minor`,
      color: "#065f46",
    };
  }
  if (score >= 75) {
    return {
      label: "Good",
      detail: `${openIssueCount} issue${openIssueCount === 1 ? "" : "s"}`,
      color: "#92400e",
    };
  }
  return {
    label: "Needs work",
    detail: `${openIssueCount} issue${openIssueCount === 1 ? "" : "s"}`,
    color: "#991b1b",
  };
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
          bg: "#fee2e2",
          color: "#991b1b",
          text: count !== undefined ? `${count} Error${count === 1 ? "" : "s"}` : "Error",
        }
      : severity === "WARNING"
        ? {
            icon: "alert-triangle" as const,
            tone: "warning" as const,
            bg: "#fef3c7",
            color: "#92400e",
            text: count !== undefined ? `${count} Warning${count === 1 ? "" : "s"}` : "Warning",
          }
        : severity === "SUGGESTION"
          ? {
              icon: "info" as const,
              tone: "info" as const,
              bg: "#e0f2fe",
              color: "#075985",
              text: count !== undefined ? `${count} Tip${count === 1 ? "" : "s"}` : "Suggestion",
            }
          : {
              icon: "check-circle" as const,
              tone: "success" as const,
              bg: "#d1fae5",
              color: "#065f46",
              text: "Store-ready",
            };

  return (
    <span
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: "4px",
        padding: "2px 8px",
        borderRadius: "10px",
        fontSize: "12px",
        fontWeight: 600,
        background: config.bg,
        color: config.color,
        whiteSpace: "nowrap",
      }}
    >
      <s-icon type={config.icon} tone={config.tone} size="small" />
      {config.text}
    </span>
  );
}

export function JobStatusBadge({ status }: { status: JobStatus | string }) {
  const info = formatJobStatus(status);
  return (
    <span
      style={{
        display: "inline-block",
        padding: "2px 8px",
        borderRadius: "10px",
        fontSize: "11px",
        fontWeight: 600,
        background: info.bg,
        color: info.color,
        whiteSpace: "nowrap",
      }}
    >
      {info.label}
    </span>
  );
}

export function UpdateStatusBadge({ status }: { status: UpdateStatus | string }) {
  const map: Record<string, { label: string; bg: string; color: string }> = {
    SUCCESS: { label: "Applied", bg: "#d1fae5", color: "#065f46" },
    FAILED: { label: "Needs retry", bg: "#fee2e2", color: "#991b1b" },
    REVERTED: { label: "Reverted", bg: "#f3f4f6", color: "#4b5563" },
  };
  const info = map[status] ?? { label: status, bg: "#f3f4f6", color: "#374151" };
  return (
    <span
      style={{
        display: "inline-block",
        padding: "2px 8px",
        borderRadius: "10px",
        fontSize: "11px",
        fontWeight: 600,
        background: info.bg,
        color: info.color,
        whiteSpace: "nowrap",
      }}
    >
      {info.label}
    </span>
  );
}

export function SkeletonLines({ rows = 3 }: { rows?: number }) {
  return (
    <div aria-busy="true" aria-label="Loading content" style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
      {Array.from({ length: rows }).map((_, i) => (
        <div
          key={i}
          style={{
            height: "18px",
            width: i === rows - 1 ? "65%" : "100%",
            borderRadius: "6px",
            background: "#e5e7eb",
          }}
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
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(0, 0, 0, 0.45)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        zIndex: 1000,
        padding: "16px",
      }}
    >
      <div
        style={{
          background: "#ffffff",
          borderRadius: "10px",
          maxWidth: "680px",
          width: "100%",
          maxHeight: "82vh",
          overflowY: "auto",
          padding: "20px",
          boxShadow: "0 10px 30px rgba(0, 0, 0, 0.2)",
        }}
      >
        <h2 style={{ margin: "0 0 8px 0", fontSize: "18px", color: "#1a1a1a" }}>
          {title}
        </h2>
        <p style={{ margin: "0 0 14px 0", fontSize: "13px", color: "#4b5563" }}>
          {description}
        </p>
        {children}
        <div
          style={{
            display: "flex",
            gap: "10px",
            justifyContent: "flex-end",
            marginTop: "16px",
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
