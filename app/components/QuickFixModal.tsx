import { useEffect, useState } from "react";
import { useAppBridge } from "@shopify/app-bridge-react";
import { SeverityBadge, formatFieldLabel } from "./ui";

export interface QuickFixIssueItem {
  id: string;
  productId: string;
  productTitle: string;
  adminUrl: string | null;
  issueCode: string;
  fieldKey: string;
  severity: "ERROR" | "WARNING" | "SUGGESTION";
  message: string;
  whyFlagged: string;
  currentValue?: string | null;
  actionKind: "AI" | "MANUAL" | "OPEN_SHOPIFY";
  instruction?: string;
}

interface InlineSuggestion {
  id: string;
  fieldKey: string;
  originalValue: string | null;
  suggestedValue: string;
  finalValue?: string | null;
  explanation?: string | null;
  evidenceStatus?: string;
  status: string;
}

export function QuickFixModal({
  issue,
  onClose,
  onFixed,
}: {
  issue: QuickFixIssueItem;
  onClose: () => void;
  onFixed: () => void;
}) {
  const shopify = useAppBridge();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [manualValue, setManualValue] = useState(issue.currentValue ?? "");
  const [confirmManual, setConfirmManual] = useState(false);
  const [suggestion, setSuggestion] = useState<InlineSuggestion | null>(null);
  const [editing, setEditing] = useState(false);
  const [draftText, setDraftText] = useState("");
  const [confirmApply, setConfirmApply] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const callApi = async (entries: Array<[string, string]>) => {
    setBusy(true);
    setError(null);
    try {
      const fd = new FormData();
      for (const [k, v] of entries) fd.append(k, v);
      const res = await fetch("/app/api/issue-fix", { method: "POST", body: fd });
      const data = (await res.json()) as {
        ok?: boolean;
        error?: string;
        message?: string;
        suggestion?: InlineSuggestion | null;
      };
      if (!res.ok || !data.ok) {
        setError(data.error ?? "We couldn't save this change. Please try again.");
        return null;
      }
      return data;
    } catch {
      setError("Network error. Please try again.");
      return null;
    } finally {
      setBusy(false);
    }
  };

  const handleGenerate = async () => {
    const data = await callApi([
      ["intent", "generate_field_suggestion"],
      ["productId", issue.productId],
      ["fieldKey", issue.fieldKey === "seo" ? "seoTitle" : issue.fieldKey],
    ]);
    if (data?.suggestion) {
      setSuggestion(data.suggestion);
      setDraftText(data.suggestion.suggestedValue);
    } else if (data && !data.suggestion) {
      setError("The AI did not find enough reliable facts to suggest a change. You can edit this in Shopify Admin.");
    }
  };

  const handleReview = async (
    decision: "APPROVED" | "EDITED_APPROVED" | "REJECTED",
  ) => {
    if (!suggestion) return;
    const entries: Array<[string, string]> = [
      ["intent", "review_suggestion"],
      ["suggestionId", suggestion.id],
      ["decision", decision],
    ];
    if (decision === "EDITED_APPROVED") {
      entries.push(["editedValue", draftText]);
    }
    const data = await callApi(entries);
    if (data?.suggestion) {
      if (decision === "REJECTED") {
        setSuggestion(null);
        shopify.toast.show("Suggestion rejected.");
      } else {
        setSuggestion(data.suggestion);
        setEditing(false);
        shopify.toast.show("Approved. Review before/after to apply.");
      }
    }
  };

  const handleApplySuggestion = async () => {
    if (!suggestion) return;
    const data = await callApi([
      ["intent", "apply_suggestion"],
      ["suggestionId", suggestion.id],
    ]);
    if (data?.ok) {
      shopify.toast.show(data.message ?? "Updated product in Shopify.");
      onFixed();
      onClose();
    }
  };

  const handleManualApply = async () => {
    const data = await callApi([
      ["intent", "manual_fix"],
      ["productId", issue.productId],
      ["fieldKey", issue.fieldKey],
      ["value", manualValue],
      ["confirmed", "true"],
    ]);
    if (data?.ok) {
      shopify.toast.show(data.message ?? "Saved and updated Shopify.");
      onFixed();
      onClose();
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Fix ${formatFieldLabel(issue.fieldKey)}`}
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(0,0,0,0.45)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        zIndex: 1100,
        padding: "16px",
      }}
    >
      <div
        style={{
          background: "#ffffff",
          borderRadius: "10px",
          maxWidth: "600px",
          width: "100%",
          maxHeight: "85vh",
          overflowY: "auto",
          padding: "20px",
          boxShadow: "0 10px 30px rgba(0,0,0,0.22)",
        }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", gap: "10px", alignItems: "flex-start" }}>
          <div>
            <div style={{ display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap", marginBottom: "6px" }}>
              <SeverityBadge severity={issue.severity} />
              <strong style={{ fontSize: "14px" }}>
                {formatFieldLabel(issue.fieldKey)}
              </strong>
            </div>
            <h2 style={{ margin: "0 0 4px 0", fontSize: "17px" }}>
              {issue.productTitle}
            </h2>
          </div>
          <s-button variant="tertiary" onClick={onClose}>
            Close
          </s-button>
        </div>

        <p style={{ margin: "10px 0 4px 0", fontWeight: 500, fontSize: "14px" }}>
          {issue.message}
        </p>
        <p style={{ margin: "0 0 14px 0", fontSize: "13px", color: "#4b5563" }}>
          Why it matters: {issue.whyFlagged}
        </p>

        {error && (
          <div style={{ background: "#fee2e2", color: "#991b1b", borderRadius: "6px", padding: "10px", fontSize: "13px", marginBottom: "12px" }}>
            {error}
          </div>
        )}

        {/* AI-FIXABLE FLOW */}
        {issue.actionKind === "AI" && (
          <div>
            {!suggestion ? (
              <s-button
                variant="primary"
                onClick={handleGenerate}
                {...(busy ? { loading: true, disabled: true } : {})}
              >
                Generate suggestion
              </s-button>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
                <div style={{ background: "#f9fafb", border: "1px solid #e5e7eb", borderRadius: "6px", padding: "10px" }}>
                  <div style={{ fontSize: "11px", fontWeight: 600, color: "#6b7280" }}>
                    CURRENT VALUE
                  </div>
                  <div style={{ fontSize: "13px", marginTop: "4px", whiteSpace: "pre-wrap" }}>
                    {suggestion.originalValue || "— (Empty)"}
                  </div>
                </div>
                <div style={{ background: "#f0fdf4", border: "1px solid #bbf7d0", borderRadius: "6px", padding: "10px" }}>
                  <div style={{ fontSize: "11px", fontWeight: 600, color: "#166534" }}>
                    {suggestion.status === "EDITED_APPROVED"
                      ? "FINAL VALUE (EDITED)"
                      : "PROPOSED VALUE"}
                  </div>
                  {editing ? (
                    <textarea
                      value={draftText}
                      onChange={(e) => setDraftText(e.target.value)}
                      rows={4}
                      style={{ width: "100%", marginTop: "6px", padding: "6px", borderRadius: "4px", border: "1px solid #86efac" }}
                    />
                  ) : (
                    <div style={{ fontSize: "13px", marginTop: "4px", whiteSpace: "pre-wrap" }}>
                      {suggestion.finalValue ?? suggestion.suggestedValue}
                    </div>
                  )}
                </div>

                {suggestion.status === "PENDING" && !editing && (
                  <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                    <s-button variant="primary" onClick={() => handleReview("APPROVED")} {...(busy ? { disabled: true } : {})}>
                      Approve
                    </s-button>
                    <s-button onClick={() => setEditing(true)} {...(busy ? { disabled: true } : {})}>
                      Edit and approve
                    </s-button>
                    <s-button variant="tertiary" onClick={() => handleReview("REJECTED")} {...(busy ? { disabled: true } : {})}>
                      Reject
                    </s-button>
                  </div>
                )}

                {suggestion.status === "PENDING" && editing && (
                  <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                    <s-button variant="primary" onClick={() => handleReview("EDITED_APPROVED")} {...(busy ? { disabled: true } : {})}>
                      Save and approve
                    </s-button>
                    <s-button variant="tertiary" onClick={() => setEditing(false)}>
                      Cancel
                    </s-button>
                  </div>
                )}

                {(suggestion.status === "APPROVED" || suggestion.status === "EDITED_APPROVED") && !confirmApply && (
                  <s-button variant="primary" onClick={() => setConfirmApply(true)} {...(busy ? { disabled: true } : {})}>
                    Apply to Shopify
                  </s-button>
                )}

                {confirmApply && (
                  <div style={{ border: "1px solid #d1d5db", borderRadius: "6px", padding: "10px", background: "#f9fafb" }}>
                    <p style={{ margin: "0 0 8px 0", fontSize: "13px" }}>
                      Confirm writing this change to <strong>{issue.productTitle}</strong> in Shopify?
                    </p>
                    <div style={{ display: "flex", gap: "8px" }}>
                      <s-button variant="primary" onClick={handleApplySuggestion} {...(busy ? { loading: true, disabled: true } : {})}>
                        Confirm &amp; Apply
                      </s-button>
                      <s-button variant="tertiary" onClick={() => setConfirmApply(false)}>
                        Cancel
                      </s-button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* MANUAL FIX FLOW */}
        {issue.actionKind === "MANUAL" && (
          <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
            <label htmlFor="quickfix-manual-input" style={{ fontSize: "13px", fontWeight: 500 }}>
              Enter the verified {formatFieldLabel(issue.fieldKey).toLowerCase()} (AI never guesses unknown facts):
            </label>
            <input
              id="quickfix-manual-input"
              type="text"
              value={manualValue}
              onChange={(e) => setManualValue(e.target.value)}
              placeholder={`e.g. Enter ${formatFieldLabel(issue.fieldKey).toLowerCase()}`}
              style={{ padding: "8px 10px", borderRadius: "6px", border: "1px solid #c9cccf", fontSize: "14px" }}
            />
            {!confirmManual ? (
              <s-button
                variant="primary"
                onClick={() => setConfirmManual(true)}
                {...(!manualValue.trim() || busy ? { disabled: true } : {})}
              >
                Save and apply
              </s-button>
            ) : (
              <div style={{ border: "1px solid #d1d5db", borderRadius: "6px", padding: "10px", background: "#f9fafb" }}>
                <div style={{ fontSize: "12px", color: "#6b7280" }}>
                  Before: {issue.currentValue || "— (Empty)"}
                </div>
                <div style={{ fontSize: "12px", color: "#065f46", marginBottom: "8px" }}>
                  After: <strong>{manualValue.trim()}</strong>
                </div>
                <div style={{ display: "flex", gap: "8px" }}>
                  <s-button
                    variant="primary"
                    onClick={handleManualApply}
                    {...(busy ? { loading: true, disabled: true } : {})}
                  >
                    Confirm &amp; Update Shopify
                  </s-button>
                  <s-button variant="tertiary" onClick={() => setConfirmManual(false)}>
                    Cancel
                  </s-button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* OPEN IN SHOPIFY FLOW */}
        {issue.actionKind === "OPEN_SHOPIFY" && (
          <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
            <p style={{ margin: 0, fontSize: "13px", color: "#374151" }}>
              {issue.instruction ?? "Open this product in Shopify Admin to complete this fix."}
            </p>
            {issue.adminUrl && (
              <s-button variant="primary" href={issue.adminUrl} target="_blank">
                Open in Shopify
              </s-button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
