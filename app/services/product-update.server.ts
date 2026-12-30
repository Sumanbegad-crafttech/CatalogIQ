/**
 * CatalogIQ Field-Specific Shopify Product Update Service (API 2026-10)
 *
 * SAFETY ORDER BEFORE EVERY WRITE:
 * 1. Re-check suggestion status is APPROVED or EDITED_APPROVED (idempotent guard rejects APPLIED).
 * 2. Re-check product belongs to the authenticated shopId.
 * 3. Validate fieldKey and final merchant-approved value (edited value wins).
 * 4. Fetch current Shopify value and store it as previousValue.
 * 5. Send the field-specific Admin GraphQL mutation (with throttle retry).
 * 6. Handle GraphQL errors and userErrors.
 * 7. Record UpdateHistory, mark APPLIED or APPLY_FAILED, update local DB & recalculate score.
 */
import type { PrismaClient } from "@prisma/client";
import defaultDb from "../db.server";
import {
  executeShopifyGraphQL,
  fetchSingleProduct,
  type AdminGraphQLClient,
  type NormalizedShopifyProduct,
} from "./shopify.server";
import { upsertShopifyProduct } from "./product-sync.server";
import {
  getFinalApprovedValue,
  isSuggestionReadyToApply,
  validateEditedValue,
} from "./approval.server";
import { mapDbProductToAuditInput } from "./audit.server";
import { evaluateProductRules } from "../rules";
import { calculateProductScore } from "./scoring.server";

export const PRODUCT_UPDATE_MUTATION = `#graphql
  mutation CatalogIQProductUpdate($input: ProductInput!) {
    productUpdate(input: $input) {
      product {
        id
        title
        descriptionHtml
        tags
        seo {
          title
          description
        }
      }
      userErrors {
        field
        message
      }
    }
  }
`;

export const METAFIELDS_SET_MUTATION = `#graphql
  mutation CatalogIQMetafieldsSet($metafields: [MetafieldsSetInput!]!) {
    metafieldsSet(metafields: $metafields) {
      metafields {
        id
        namespace
        key
        value
        type
      }
      userErrors {
        field
        message
        code
      }
    }
  }
`;

export const ATTRIBUTE_METAFIELD_KEYS = new Set([
  "color",
  "material",
  "fit",
  "pattern",
]);

export function parseTagsValue(raw: string): string[] {
  return Array.from(
    new Set(
      raw
        .split(",")
        .map((t) => t.trim())
        .filter(Boolean),
    ),
  );
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function buildHighlightsHtml(
  currentHtml: string | null,
  highlightsText: string,
): string {
  const bullets = highlightsText
    .split(/\r?\n/)
    .map((line) => line.replace(/^[•\-*]\s*/, "").trim())
    .filter(Boolean);
  const listHtml = `<ul>${bullets.map((b) => `<li>${escapeHtml(b)}</li>`).join("")}</ul>`;
  return currentHtml?.trim() ? `${currentHtml.trim()}\n${listHtml}` : listHtml;
}

function readCurrentFieldValue(
  current: NormalizedShopifyProduct | null,
  fieldKey: string,
): string | null {
  if (!current) return null;
  switch (fieldKey) {
    case "title":
      return current.title ?? null;
    case "description":
    case "highlights":
      return current.descriptionHtml ?? null;
    case "tags":
      return current.tags.join(", ");
    case "seoTitle":
      return current.seoTitle ?? null;
    case "seoDescription":
      return current.seoDescription ?? null;
    default:
      if (ATTRIBUTE_METAFIELD_KEYS.has(fieldKey)) {
        const mf = current.metafields.find(
          (m) => m.namespace === "custom" && m.key === fieldKey,
        );
        return mf?.value ?? null;
      }
      return null;
  }
}

export interface MutationDispatchResult {
  ok: boolean;
  errorMessage?: string;
  shopifyMeta?: Record<string, unknown>;
}

/**
 * Field-specific dispatcher mapping each supported CatalogIQ fieldKey
 * to its exact Shopify Admin GraphQL 2026-10 mutation and input shape.
 */
export async function applyFieldToShopify(
  admin: AdminGraphQLClient,
  shopifyProductId: string,
  fieldKey: string,
  value: string,
  currentProduct: NormalizedShopifyProduct | null,
): Promise<MutationDispatchResult> {
  if (ATTRIBUTE_METAFIELD_KEYS.has(fieldKey)) {
    const res = await executeShopifyGraphQL<{
      metafieldsSet?: {
        metafields?: Array<{ id: string; key: string; value: string }>;
        userErrors?: Array<{ field?: string[]; message: string; code?: string }>;
      };
    }>(admin, METAFIELDS_SET_MUTATION, {
      variables: {
        metafields: [
          {
            ownerId: shopifyProductId,
            namespace: "custom",
            key: fieldKey,
            type: "single_line_text_field",
            value,
          },
        ],
      },
    });

    if (res.errors?.length) {
      return {
        ok: false,
        errorMessage: res.errors.map((e) => e.message).join("; "),
      };
    }

    const userErrors = res.data?.metafieldsSet?.userErrors ?? [];
    if (userErrors.length > 0) {
      return {
        ok: false,
        errorMessage: userErrors.map((e) => e.message).join("; "),
      };
    }

    return {
      ok: true,
      shopifyMeta: { mutation: "metafieldsSet", fieldKey },
    };
  }

  let input: Record<string, unknown> | null = null;

  switch (fieldKey) {
    case "title":
      input = { id: shopifyProductId, title: value };
      break;
    case "description":
      input = {
        id: shopifyProductId,
        descriptionHtml: value.includes("<") ? value : `<p>${escapeHtml(value)}</p>`,
      };
      break;
    case "highlights":
      input = {
        id: shopifyProductId,
        descriptionHtml: buildHighlightsHtml(
          currentProduct?.descriptionHtml ?? null,
          value,
        ),
      };
      break;
    case "tags":
      input = { id: shopifyProductId, tags: parseTagsValue(value) };
      break;
    case "seoTitle":
      input = {
        id: shopifyProductId,
        seo: {
          title: value,
          description: currentProduct?.seoDescription ?? undefined,
        },
      };
      break;
    case "seoDescription":
      input = {
        id: shopifyProductId,
        seo: {
          title: currentProduct?.seoTitle ?? undefined,
          description: value,
        },
      };
      break;
    default:
      return {
        ok: false,
        errorMessage: `Unsupported fieldKey "${fieldKey}" for Shopify updates.`,
      };
  }

  const res = await executeShopifyGraphQL<{
    productUpdate?: {
      product?: { id: string };
      userErrors?: Array<{ field?: string[]; message: string }>;
    };
  }>(admin, PRODUCT_UPDATE_MUTATION, {
    variables: { input },
  });

  if (res.errors?.length) {
    return {
      ok: false,
      errorMessage: res.errors.map((e) => e.message).join("; "),
    };
  }

  const userErrors = res.data?.productUpdate?.userErrors ?? [];
  if (userErrors.length > 0) {
    return {
      ok: false,
      errorMessage: userErrors.map((e) => e.message).join("; "),
    };
  }

  return {
    ok: true,
    shopifyMeta: { mutation: "productUpdate", fieldKey },
  };
}

export interface ApplySuggestionResult {
  suggestionId: string;
  productId: string;
  fieldKey: string;
  status: "APPLIED" | "APPLY_FAILED" | "SKIPPED_ALREADY_APPLIED";
  previousValue: string | null;
  newValue: string | null;
  errorMessage?: string;
}

export interface ApplySuggestionOptions {
  db?: PrismaClient;
  admin: AdminGraphQLClient;
}

/**
 * Applies a single merchant-approved suggestion to Shopify safely and idempotently.
 */
export async function applyApprovedSuggestion(
  shopId: string,
  suggestionId: string,
  options: ApplySuggestionOptions,
): Promise<ApplySuggestionResult> {
  const db = options.db ?? defaultDb;

  const suggestion = await db.aiSuggestion.findFirst({
    where: { id: suggestionId, shopId },
    include: {
      product: true,
      approvalRecords: { orderBy: { decidedAt: "desc" }, take: 1 },
    },
  });

  if (!suggestion) {
    throw new Error("Suggestion not found for authenticated shop.");
  }

  // Idempotency guard: already applied suggestions are safely skipped
  if (suggestion.status === "APPLIED") {
    return {
      suggestionId: suggestion.id,
      productId: suggestion.productId,
      fieldKey: suggestion.fieldKey,
      status: "SKIPPED_ALREADY_APPLIED",
      previousValue: suggestion.originalValue,
      newValue: null,
    };
  }

  // Safety guard: NEVER apply unapproved or rejected suggestions
  if (!isSuggestionReadyToApply(suggestion.status)) {
    throw new Error(
      `Cannot apply suggestion with status "${suggestion.status}". Only APPROVED or EDITED_APPROVED suggestions can be written to Shopify.`,
    );
  }

  // Verify product belongs to shop
  if (suggestion.product.shopId !== shopId) {
    throw new Error("Cross-shop product update rejected.");
  }

  const latestApproval = suggestion.approvalRecords[0] ?? null;
  const rawFinalValue = getFinalApprovedValue(suggestion, latestApproval);
  if (!rawFinalValue) {
    throw new Error("No final approved value found for suggestion.");
  }

  const validatedValue = validateEditedValue(suggestion.fieldKey, rawFinalValue);

  // Fetch current live Shopify value before mutating
  let currentProduct: NormalizedShopifyProduct | null = null;
  try {
    currentProduct = await fetchSingleProduct(
      options.admin,
      suggestion.product.shopifyProductId,
    );
  } catch (err) {
    const message = `Failed to read current Shopify product before update: ${err instanceof Error ? err.message : String(err)}`;
    await db.updateHistory.create({
      data: {
        shopId,
        productId: suggestion.productId,
        suggestionId: suggestion.id,
        fieldKey: suggestion.fieldKey,
        previousValue: suggestion.originalValue,
        newValue: validatedValue,
        status: "FAILED",
        errorMessage: message,
      },
    });
    await db.aiSuggestion.update({
      where: { id: suggestion.id },
      data: { status: "APPLY_FAILED" },
    });
    return {
      suggestionId: suggestion.id,
      productId: suggestion.productId,
      fieldKey: suggestion.fieldKey,
      status: "APPLY_FAILED",
      previousValue: suggestion.originalValue,
      newValue: validatedValue,
      errorMessage: message,
    };
  }

  const previousValue = readCurrentFieldValue(currentProduct, suggestion.fieldKey);

  const mutationResult = await applyFieldToShopify(
    options.admin,
    suggestion.product.shopifyProductId,
    suggestion.fieldKey,
    validatedValue,
    currentProduct,
  );

  if (!mutationResult.ok) {
    await db.updateHistory.create({
      data: {
        shopId,
        productId: suggestion.productId,
        suggestionId: suggestion.id,
        fieldKey: suggestion.fieldKey,
        previousValue,
        newValue: validatedValue,
        status: "FAILED",
        errorMessage: mutationResult.errorMessage ?? "Unknown Shopify error",
      },
    });
    await db.aiSuggestion.update({
      where: { id: suggestion.id },
      data: { status: "APPLY_FAILED" },
    });
    return {
      suggestionId: suggestion.id,
      productId: suggestion.productId,
      fieldKey: suggestion.fieldKey,
      status: "APPLY_FAILED",
      previousValue,
      newValue: validatedValue,
      errorMessage: mutationResult.errorMessage,
    };
  }

  const now = new Date();
  await db.updateHistory.create({
    data: {
      shopId,
      productId: suggestion.productId,
      suggestionId: suggestion.id,
      fieldKey: suggestion.fieldKey,
      previousValue,
      newValue: validatedValue,
      status: "SUCCESS",
      shopifyMeta: mutationResult.shopifyMeta as object,
    },
  });

  await db.aiSuggestion.update({
    where: { id: suggestion.id },
    data: {
      status: "APPLIED",
      appliedAt: now,
    },
  });

  // Reconcile local product copy & recalculate healthScore
  try {
    const refreshed = await fetchSingleProduct(
      options.admin,
      suggestion.product.shopifyProductId,
    );
    if (refreshed) {
      await upsertShopifyProduct(shopId, refreshed, db);
      const localProduct = await db.product.findFirst({
        where: { id: suggestion.productId, shopId },
        include: { variants: true, images: true },
      });
      if (localProduct) {
        const evalRes = evaluateProductRules(mapDbProductToAuditInput(localProduct));
        const newScore = calculateProductScore(evalRes);
        const failingCodes = evalRes.issues.map((i) => i.ruleCode);
        await db.auditIssue.updateMany({
          where: {
            shopId,
            productId: localProduct.id,
            status: "OPEN",
            ...(failingCodes.length > 0
              ? { issueCode: { notIn: failingCodes } }
              : {}),
          },
          data: { status: "RESOLVED", resolvedAt: now },
        });
        await db.product.updateMany({
          where: { id: localProduct.id, shopId },
          data: { healthScore: newScore },
        });
      }
    }
  } catch {
    // Non-fatal reconciliation error: Shopify write succeeded and is recorded in UpdateHistory
  }

  return {
    suggestionId: suggestion.id,
    productId: suggestion.productId,
    fieldKey: suggestion.fieldKey,
    status: "APPLIED",
    previousValue,
    newValue: validatedValue,
  };
}

/**
 * Safely retries an APPLY_FAILED suggestion by verifying it belongs to the shop
 * AND has a prior explicit APPROVED / EDITED_APPROVED decision in ApprovalRecord.
 * Never retries REJECTED or PENDING suggestions.
 */
export async function retryFailedSuggestion(
  shopId: string,
  suggestionId: string,
  options: ApplySuggestionOptions,
): Promise<ApplySuggestionResult> {
  const db = options.db ?? defaultDb;

  const suggestion = await db.aiSuggestion.findFirst({
    where: { id: suggestionId, shopId },
    include: {
      approvalRecords: { orderBy: { decidedAt: "desc" }, take: 1 },
    },
  });

  if (!suggestion) {
    throw new Error("Suggestion not found for authenticated shop.");
  }

  if (suggestion.status !== "APPLY_FAILED") {
    throw new Error(
      `Only APPLY_FAILED suggestions can be retried (current: ${suggestion.status}).`,
    );
  }

  const latestApproval = suggestion.approvalRecords[0];
  if (
    !latestApproval ||
    (latestApproval.decision !== "APPROVED" &&
      latestApproval.decision !== "EDITED_APPROVED")
  ) {
    throw new Error(
      "Cannot retry suggestion without a prior merchant approval record.",
    );
  }

  // Restore to its recorded approved status, then delegate to the standard safe updater
  await db.aiSuggestion.update({
    where: { id: suggestion.id },
    data: { status: latestApproval.decision },
  });

  return applyApprovedSuggestion(shopId, suggestion.id, options);
}
