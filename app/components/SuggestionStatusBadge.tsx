import type { SuggestionStatus } from "@prisma/client";

const BADGE_MAP: Record<
  SuggestionStatus,
  { variant: "info" | "success" | "neutral" | "critical"; label: string }
> = {
  PENDING: { variant: "info", label: "Pending review" },
  APPROVED: { variant: "success", label: "Approved" },
  EDITED_APPROVED: { variant: "success", label: "Edited & Approved" },
  APPLIED: { variant: "neutral", label: "Applied" },
  REJECTED: { variant: "neutral", label: "Rejected" },
  APPLY_FAILED: { variant: "critical", label: "Apply failed" },
};

export function SuggestionStatusBadge({
  status,
}: {
  status: SuggestionStatus;
}) {
  const info = BADGE_MAP[status] ?? { variant: "neutral", label: status };
  return (
    <span className={`ciq-badge ciq-badge--${info.variant}`}>
      {info.label}
    </span>
  );
}
