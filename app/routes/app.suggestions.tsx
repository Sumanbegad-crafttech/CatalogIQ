import { useState } from "react";
import type { ApprovalDecision, SuggestionStatus } from "@prisma/client";
import type {
  ActionFunctionArgs,
  HeadersFunction,
  LoaderFunctionArgs,
} from "react-router";
import { Form, useFetcher, useLoaderData } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { requireShop } from "../services/auth.server";
import {
  applyBulkSuggestionDecision,
  applySuggestionDecision,
  listSuggestionsForShop,
} from "../services/approval.server";
import { applyApprovedSuggestion } from "../services/product-update.server";

const VALID_STATUSES = new Set<string>([
  "ALL",
  "PENDING",
  "APPROVED",
  "EDITED_APPROVED",
  "REJECTED",
  "APPLIED",
  "APPLY_FAILED",
]);

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { shop } = await requireShop(request);
  const url = new URL(request.url);

  const rawStatus = (url.searchParams.get("status") ?? "ALL").toUpperCase();
  const status = VALID_STATUSES.has(rawStatus)
    ? (rawStatus as SuggestionStatus | "ALL")
    : "ALL";
  const fieldKey = url.searchParams.get("field") ?? "";
  const productId = url.searchParams.get("productId") ?? "";
  const search = url.searchParams.get("q") ?? "";

  const suggestions = await listSuggestionsForShop(shop.id, {
    status,
    fieldKey,
    productId,
    search,
  });

  return {
    filters: { status, fieldKey, productId, search },
    suggestions: suggestions.map((s) => {
      const latestApproval = s.approvalRecords[0] ?? null;
      const meta = (s.evidenceMetadata ?? {}) as {
        source?: string | null;
        unsupportedClaims?: string[];
      };

      return {
        id: s.id,
        productId: s.product.id,
        productTitle: s.product.title,
        fieldKey: s.fieldKey,
        originalValue: s.originalValue,
        suggestedValue: s.suggestedValue,
        editedValue: latestApproval?.editedValue ?? null,
        explanation: s.explanation,
        evidenceStatus: s.evidenceStatus,
        evidenceSource: meta.source ?? null,
        unsupportedClaims: meta.unsupportedClaims ?? [],
        status: s.status,
        provider: s.provider,
        model: s.model,
        createdAt: s.createdAt.toISOString(),
        reviewedAt: s.reviewedAt ? s.reviewedAt.toISOString() : null,
      };
    }),
  };
};

export const action = async ({ request }: ActionFunctionArgs) => {
  const { shop, admin } = await requireShop(request);
  const formData = await request.formData();
  const intent = String(formData.get("intent") ?? "");

  try {
    if (intent === "apply_single") {
      const suggestionId = String(formData.get("suggestionId") ?? "");
      const res = await applyApprovedSuggestion(shop.id, suggestionId, { admin });
      if (res.status === "APPLY_FAILED") {
        return {
          ok: false,
          message: null,
          error: `Apply failed for ${res.fieldKey}: ${res.errorMessage}`,
        };
      }
      if (res.status === "SKIPPED_ALREADY_APPLIED") {
        return {
          ok: true,
          message: `Already applied to Shopify (${res.fieldKey}).`,
          error: null,
        };
      }
      return {
        ok: true,
        message: `Applied ${res.fieldKey} change to Shopify successfully.`,
        error: null,
      };
    }

    if (intent === "bulk_approve" || intent === "bulk_reject") {
      const ids = formData.getAll("suggestionIds").map(String).filter(Boolean);
      if (ids.length === 0) {
        return { ok: false, error: "Select at least one pending suggestion." };
      }
      const decision = intent === "bulk_approve" ? "APPROVED" : "REJECTED";
      const result = await applyBulkSuggestionDecision(shop.id, ids, decision);
      return {
        ok: result.failed === 0,
        message: `${result.succeeded} updated, ${result.failed} failed.`,
        error: result.failures[0]?.error ?? null,
      };
    }

    const suggestionId = String(formData.get("suggestionId") ?? "");
    const decision = String(formData.get("decision") ?? "") as ApprovalDecision;
    const editedValue = formData.get("editedValue");

    await applySuggestionDecision({
      shopId: shop.id,
      suggestionId,
      decision,
      editedValue: editedValue !== null ? String(editedValue) : undefined,
    });

    return { ok: true, message: `Suggestion marked ${decision}.` };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Failed to update suggestion.",
    };
  }
};

function statusBadgeStyle(status: string) {
  if (status === "APPROVED" || status === "EDITED_APPROVED" || status === "APPLIED") {
    return { bg: "#d1fae5", color: "#065f46" };
  }
  if (status === "REJECTED" || status === "APPLY_FAILED") {
    return { bg: "#fee2e2", color: "#991b1b" };
  }
  return { bg: "#e0f2fe", color: "#075985" };
}

function simpleWordDiff(original: string | null, proposed: string) {
  if (!original || original.trim().length === 0) {
    return null;
  }
  if (original.length < 40 && proposed.length < 40) {
    return null;
  }
  const origWords = new Set(original.toLowerCase().split(/\s+/).filter(Boolean));
  const newWords = proposed.split(/\s+/).filter(Boolean);
  const addedCount = newWords.filter(
    (w) => !origWords.has(w.toLowerCase()),
  ).length;
  return `${addedCount} new/changed word(s) vs original (${original.length} → ${proposed.length} chars)`;
}

export default function SuggestionsReviewPage() {
  const { suggestions, filters } = useLoaderData<typeof loader>();
  const fetcher = useFetcher<typeof action>();
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftText, setDraftText] = useState("");

  const pendingIds = suggestions
    .filter((s) => s.status === "PENDING")
    .map((s) => s.id);

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  };

  const toggleSelectAllPending = () => {
    if (selectedIds.length === pendingIds.length) {
      setSelectedIds([]);
    } else {
      setSelectedIds(pendingIds);
    }
  };

  const submitBulk = (intent: "bulk_approve" | "bulk_reject") => {
    const fd = new FormData();
    fd.set("intent", intent);
    for (const id of selectedIds) {
      fd.append("suggestionIds", id);
    }
    fetcher.submit(fd, { method: "POST" });
    setSelectedIds([]);
  };

  const submitSingle = (
    suggestionId: string,
    decision: ApprovalDecision,
    editedValue?: string,
  ) => {
    const fd = new FormData();
    fd.set("suggestionId", suggestionId);
    fd.set("decision", decision);
    if (editedValue !== undefined) {
      fd.set("editedValue", editedValue);
    }
    fetcher.submit(fd, { method: "POST" });
    if (decision === "EDITED_APPROVED") {
      setEditingId(null);
    }
  };

  const actionResult = fetcher.data as
    | { ok?: boolean; message?: string; error?: string | null }
    | undefined;

  return (
    <s-page heading="AI Suggestions & Review">
      <s-section heading="Filter Suggestions">
        <Form
          method="get"
          style={{
            display: "flex",
            gap: "10px",
            flexWrap: "wrap",
            alignItems: "center",
          }}
        >
          <input
            type="text"
            name="q"
            defaultValue={filters.search}
            placeholder="Search product, field, or text..."
            style={{
              padding: "7px 10px",
              borderRadius: "6px",
              border: "1px solid #c9cccf",
              minWidth: "220px",
            }}
          />
          <select
            name="status"
            defaultValue={filters.status}
            style={{
              padding: "7px 10px",
              borderRadius: "6px",
              border: "1px solid #c9cccf",
            }}
          >
            <option value="ALL">All statuses</option>
            <option value="PENDING">Pending review</option>
            <option value="APPROVED">Approved</option>
            <option value="EDITED_APPROVED">Edited &amp; Approved</option>
            <option value="REJECTED">Rejected</option>
            <option value="APPLIED">Applied</option>
            <option value="APPLY_FAILED">Apply Failed</option>
          </select>
          <select
            name="field"
            defaultValue={filters.fieldKey}
            style={{
              padding: "7px 10px",
              borderRadius: "6px",
              border: "1px solid #c9cccf",
            }}
          >
            <option value="">All fields</option>
            <option value="title">Title</option>
            <option value="description">Description</option>
            <option value="highlights">Highlights</option>
            <option value="seoTitle">SEO Title</option>
            <option value="seoDescription">SEO Description</option>
            <option value="tags">Tags</option>
            <option value="color">Color</option>
            <option value="material">Material</option>
            <option value="fit">Fit</option>
            <option value="pattern">Pattern</option>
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
            Filter
          </button>
          <s-link href="/app/suggestions">Reset</s-link>
        </Form>
      </s-section>

      {actionResult?.message && (
        <s-section>
          <s-box padding="base" borderWidth="base" borderRadius="base" background="subdued">
            <s-paragraph>
              <strong>{actionResult.ok ? "Updated:" : "Notice:"}</strong>{" "}
              {actionResult.message}
              {actionResult.error ? ` (${actionResult.error})` : ""}
            </s-paragraph>
          </s-box>
        </s-section>
      )}
      {!actionResult?.message && actionResult?.error && (
        <s-section>
          <s-box padding="base" borderWidth="base" borderRadius="base" background="subdued">
            <s-paragraph>
              <strong>Error:</strong> {actionResult.error}
            </s-paragraph>
          </s-box>
        </s-section>
      )}

      <s-section heading={`Suggestions (${suggestions.length})`}>
        <s-paragraph>
          Review every AI suggestion before anything can be sent to Shopify.
          Only suggestions marked <strong>APPROVED</strong> or{" "}
          <strong>EDITED_APPROVED</strong> show an Apply button.
        </s-paragraph>

        {pendingIds.length > 0 && (
          <div
            style={{
              display: "flex",
              gap: "10px",
              alignItems: "center",
              margin: "12px 0",
              flexWrap: "wrap",
            }}
          >
            <label style={{ fontSize: "13px", display: "flex", gap: "6px", alignItems: "center" }}>
              <input
                type="checkbox"
                checked={
                  selectedIds.length > 0 &&
                  selectedIds.length === pendingIds.length
                }
                onChange={toggleSelectAllPending}
              />
              Select all pending ({pendingIds.length})
            </label>
            <s-button
              onClick={() => submitBulk("bulk_approve")}
              {...(selectedIds.length === 0 ? { disabled: true } : {})}
            >
              Approve selected ({selectedIds.length})
            </s-button>
            <s-button
              variant="tertiary"
              onClick={() => submitBulk("bulk_reject")}
              {...(selectedIds.length === 0 ? { disabled: true } : {})}
            >
              Reject selected ({selectedIds.length})
            </s-button>
          </div>
        )}

        {suggestions.length === 0 ? (
          <s-paragraph>
            No suggestions match your filters. Open any product from{" "}
            <s-link href="/app/products">Products / Audit</s-link> and click{" "}
            <strong>Generate suggestions</strong>.
          </s-paragraph>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
            {suggestions.map((s) => {
              const badge = statusBadgeStyle(s.status);
              const isPending = s.status === "PENDING";
              const isEditing = editingId === s.id;
              const diffSummary = simpleWordDiff(s.originalValue, s.suggestedValue);
              const finalDisplay = s.editedValue ?? s.suggestedValue;

              return (
                <div
                  key={s.id}
                  style={{
                    border: "1px solid #e1e3e5",
                    borderRadius: "8px",
                    padding: "14px",
                    background: "#ffffff",
                  }}
                >
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      flexWrap: "wrap",
                      gap: "8px",
                      marginBottom: "10px",
                    }}
                  >
                    <div style={{ display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap" }}>
                      {isPending && (
                        <input
                          type="checkbox"
                          checked={selectedIds.includes(s.id)}
                          onChange={() => toggleSelect(s.id)}
                        />
                      )}
                      <s-link href={`/app/products/${s.productId}`}>
                        <strong>{s.productTitle}</strong>
                      </s-link>
                      <span style={{ fontSize: "13px", color: "#374151" }}>
                        Field: <strong>{s.fieldKey}</strong>
                      </span>
                      <span
                        style={{
                          padding: "2px 8px",
                          borderRadius: "10px",
                          fontSize: "11px",
                          fontWeight: 600,
                          background: badge.bg,
                          color: badge.color,
                        }}
                      >
                        {s.status}
                      </span>
                      {s.evidenceStatus === "NEEDS_CONFIRMATION" && (
                        <span
                          style={{
                            padding: "2px 8px",
                            borderRadius: "10px",
                            fontSize: "11px",
                            fontWeight: 600,
                            background: "#fef3c7",
                            color: "#92400e",
                          }}
                        >
                          NEEDS CONFIRMATION
                        </span>
                      )}
                    </div>
                    {s.evidenceSource && (
                      <span style={{ fontSize: "12px", color: "#616161" }}>
                        Source: {s.evidenceSource}
                      </span>
                    )}
                  </div>

                  <div
                    style={{
                      display: "grid",
                      gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))",
                      gap: "12px",
                      marginBottom: "10px",
                    }}
                  >
                    <div
                      style={{
                        background: "#f9fafb",
                        border: "1px solid #e5e7eb",
                        borderRadius: "6px",
                        padding: "10px",
                      }}
                    >
                      <div style={{ fontSize: "11px", fontWeight: 600, color: "#6b7280", marginBottom: "4px" }}>
                        EXISTING VALUE
                      </div>
                      <div style={{ fontSize: "13px", whiteSpace: "pre-wrap" }}>
                        {s.originalValue || "— (Empty)"}
                      </div>
                    </div>

                    <div
                      style={{
                        background: "#f0fdf4",
                        border: "1px solid #bbf7d0",
                        borderRadius: "6px",
                        padding: "10px",
                      }}
                    >
                      <div style={{ fontSize: "11px", fontWeight: 600, color: "#166534", marginBottom: "4px" }}>
                        {s.editedValue ? "MERCHANT-EDITED FINAL VALUE" : "PROPOSED VALUE"}
                      </div>
                      {isEditing ? (
                        <textarea
                          value={draftText}
                          onChange={(e) => setDraftText(e.target.value)}
                          rows={4}
                          style={{
                            width: "100%",
                            padding: "6px",
                            borderRadius: "4px",
                            border: "1px solid #86efac",
                            fontSize: "13px",
                          }}
                        />
                      ) : (
                        <div style={{ fontSize: "13px", whiteSpace: "pre-wrap" }}>
                          {finalDisplay}
                        </div>
                      )}
                    </div>
                  </div>

                  {diffSummary && (
                    <div style={{ fontSize: "12px", color: "#4b5563", marginBottom: "6px" }}>
                      <strong>Diff summary:</strong> {diffSummary}
                    </div>
                  )}
                  {s.explanation && (
                    <div style={{ fontSize: "12px", color: "#616161", marginBottom: "6px" }}>
                      <strong>Why:</strong> {s.explanation}
                    </div>
                  )}
                  {s.unsupportedClaims.length > 0 && (
                    <div style={{ fontSize: "12px", color: "#92400e", marginBottom: "8px" }}>
                      <strong>Verify before approving:</strong>{" "}
                      {s.unsupportedClaims.join(", ")}
                    </div>
                  )}

                  {(s.status === "APPROVED" || s.status === "EDITED_APPROVED") && (
                    <div style={{ display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap", marginTop: "8px" }}>
                      <s-button
                        variant="primary"
                        onClick={() => {
                          const fd = new FormData();
                          fd.set("intent", "apply_single");
                          fd.set("suggestionId", s.id);
                          fetcher.submit(fd, { method: "POST" });
                        }}
                      >
                        Apply to Shopify
                      </s-button>
                      <span style={{ fontSize: "12px", color: "#616161" }}>
                        Preview above shows before &amp; after values that will be written.
                      </span>
                    </div>
                  )}

                  {isPending && (
                    <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                      {isEditing ? (
                        <>
                          <s-button
                            variant="primary"
                            onClick={() =>
                              submitSingle(s.id, "EDITED_APPROVED", draftText)
                            }
                          >
                            Save &amp; Approve
                          </s-button>
                          <s-button
                            variant="tertiary"
                            onClick={() => setEditingId(null)}
                          >
                            Cancel
                          </s-button>
                        </>
                      ) : (
                        <>
                          <s-button
                            variant="primary"
                            onClick={() => submitSingle(s.id, "APPROVED")}
                          >
                            Approve
                          </s-button>
                          <s-button
                            onClick={() => {
                              setEditingId(s.id);
                              setDraftText(s.suggestedValue);
                            }}
                          >
                            Edit &amp; Approve
                          </s-button>
                          <s-button
                            variant="tertiary"
                            onClick={() => submitSingle(s.id, "REJECTED")}
                          >
                            Reject
                          </s-button>
                        </>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </s-section>
    </s-page>
  );
}

export const headers: HeadersFunction = (headersArgs) => {
  return boundary.headers(headersArgs);
};
