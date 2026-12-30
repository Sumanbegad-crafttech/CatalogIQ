import type { SuggestionStatus } from "@prisma/client";

const BADGE_STYLES: Record<
  SuggestionStatus,
  { bg: string; color: string; label: string }
> = {
  PENDING: { bg: "#e0f2fe", color: "#075985", label: "Pending review" },
  APPROVED: { bg: "#d1fae5", color: "#065f46", label: "Approved" },
  EDITED_APPROVED: { bg: "#a7f3d0", color: "#064e3b", label: "Edited & Approved" },
  APPLIED: { bg: "#ede9fe", color: "#5b21b6", label: "Applied" },
  REJECTED: { bg: "#f3f4f6", color: "#4b5563", label: "Rejected" },
  APPLY_FAILED: { bg: "#fee2e2", color: "#991b1b", label: "Apply failed" },
};

export function SuggestionStatusBadge({
  status,
}: {
  status: SuggestionStatus;
}) {
  const style = BADGE_STYLES[status] ?? {
    bg: "#f3f4f6",
    color: "#374151",
    label: status,
  };

  return (
    <span
      style={{
        display: "inline-block",
        padding: "2px 8px",
        borderRadius: "10px",
        fontSize: "11px",
        fontWeight: 600,
        background: style.bg,
        color: style.color,
        whiteSpace: "nowrap",
      }}
    >
      {style.label}
    </span>
  );
}
