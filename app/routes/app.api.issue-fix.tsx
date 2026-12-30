import type { ActionFunctionArgs } from "react-router";
import type { ApprovalDecision } from "@prisma/client";
import db from "../db.server";
import { requireShop } from "../services/auth.server";
import { applyManualFieldFix, rescoreSingleProduct } from "../services/issue-fix.server";
import { generateSuggestionsForProduct } from "../services/ai-enrichment.server";
import { applySuggestionDecision } from "../services/approval.server";
import { applyApprovedSuggestion } from "../services/product-update.server";
import type { EnrichableField } from "../schemas/ai-enrichment.schema";

/**
 * Unified server-side endpoint for in-place issue fixes (used by Quick-Fix modal
 * on Products and Issues list AND Product Detail Fix Panel).
 *
 * SECURITY: Every intent verifies authenticated shop ownership via `requireShop`.
 */
export const action = async ({ request }: ActionFunctionArgs) => {
  const { shop, admin } = await requireShop(request);
  const formData = await request.formData();
  const intent = String(formData.get("intent") ?? "");

  try {
    if (intent === "manual_fix") {
      const productId = String(formData.get("productId") ?? "");
      const fieldKey = String(formData.get("fieldKey") ?? "");
      const value = String(formData.get("value") ?? "");
      const confirmed = String(formData.get("confirmed") ?? "") === "true";

      const result = await applyManualFieldFix({
        shopId: shop.id,
        productId,
        fieldKey,
        value,
        confirmed,
        admin,
      });

      return Response.json({
        ok: true,
        intent,
        message: `Saved ${fieldKey} and updated product score to ${result.productScore}.`,
        result,
      });
    }

    if (intent === "generate_field_suggestion") {
      const productId = String(formData.get("productId") ?? "");
      const fieldKey = String(formData.get("fieldKey") ?? "") as EnrichableField;

      const res = await generateSuggestionsForProduct(shop.id, productId, {
        requestedFields: [fieldKey],
      });

      const suggestion = res.suggestionIds[0]
        ? await db.aiSuggestion.findFirst({
            where: { id: res.suggestionIds[0], shopId: shop.id },
          })
        : null;

      return Response.json({
        ok: true,
        intent,
        suggestion: suggestion
          ? {
              id: suggestion.id,
              fieldKey: suggestion.fieldKey,
              originalValue: suggestion.originalValue,
              suggestedValue: suggestion.suggestedValue,
              explanation: suggestion.explanation,
              evidenceStatus: suggestion.evidenceStatus,
              status: suggestion.status,
            }
          : null,
      });
    }

    if (intent === "review_suggestion") {
      const suggestionId = String(formData.get("suggestionId") ?? "");
      const decision = String(formData.get("decision") ?? "") as ApprovalDecision;
      const editedValue = formData.get("editedValue");

      const res = await applySuggestionDecision({
        shopId: shop.id,
        suggestionId,
        decision,
        editedValue: editedValue !== null ? String(editedValue) : undefined,
      });

      return Response.json({
        ok: true,
        intent,
        suggestion: {
          id: res.suggestion.id,
          fieldKey: res.suggestion.fieldKey,
          originalValue: res.suggestion.originalValue,
          suggestedValue: res.suggestion.suggestedValue,
          finalValue: res.finalValue,
          status: res.suggestion.status,
        },
      });
    }

    if (intent === "generate_all_ai_for_product") {
      const productId = String(formData.get("productId") ?? "");
      const fields = formData
        .getAll("fields")
        .map(String)
        .filter(Boolean) as EnrichableField[];

      if (fields.length === 0) {
        return Response.json(
          { ok: false, error: "No AI-fixable fields found for this product." },
          { status: 400 },
        );
      }

      const uniqueFields = Array.from(new Set(fields));
      const res = await generateSuggestionsForProduct(shop.id, productId, {
        requestedFields: uniqueFields,
      });

      const created = await db.aiSuggestion.findMany({
        where: {
          id: { in: res.suggestionIds },
          shopId: shop.id,
        },
        orderBy: { createdAt: "desc" },
      });

      return Response.json({
        ok: true,
        intent,
        message:
          created.length === 0 && res.skippedFields.length > 0
            ? `Skipped ${res.skippedFields.length} field(s) that already have open suggestions.`
            : res.skippedFields.length > 0
              ? `Generated ${created.length} draft suggestion(s); skipped ${res.skippedFields.length} already open.`
              : `Generated ${created.length} draft suggestion(s) for review.`,
        skippedFields: res.skippedFields,
        suggestions: created.map((s) => ({
          id: s.id,
          fieldKey: s.fieldKey,
          originalValue: s.originalValue,
          suggestedValue: s.suggestedValue,
          explanation: s.explanation,
          evidenceStatus: s.evidenceStatus,
          status: s.status,
        })),
      });
    }

    if (intent === "apply_suggestion") {
      const suggestionId = String(formData.get("suggestionId") ?? "");
      const res = await applyApprovedSuggestion(shop.id, suggestionId, { admin });
      if (res.status === "APPLY_FAILED") {
        return Response.json(
          { ok: false, error: res.errorMessage ?? "Shopify update failed." },
          { status: 400 },
        );
      }

      const rescore = await rescoreSingleProduct(shop.id, res.productId);
      return Response.json({
        ok: true,
        intent,
        message: `Updated ${res.fieldKey}. New product score: ${rescore.productScore}.`,
        result: rescore,
      });
    }

    return Response.json(
      { ok: false, error: "Unknown fix action." },
      { status: 400 },
    );
  } catch (err) {
    return Response.json(
      {
        ok: false,
        error:
          err instanceof Error
            ? err.message
            : "We couldn't complete this update. Please try again.",
      },
      { status: 400 },
    );
  }
};
