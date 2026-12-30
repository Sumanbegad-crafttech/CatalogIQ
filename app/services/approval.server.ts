import { z } from "zod";
import type {
  ApprovalDecision,
  ApprovalRecord,
  AiSuggestion,
  PrismaClient,
  SuggestionStatus,
} from "@prisma/client";
import defaultDb from "../db.server";

export class ApprovalTransitionError extends Error {
  readonly status = 409;
  constructor(message: string) {
    super(message);
    this.name = "ApprovalTransitionError";
  }
}

export class SuggestionNotFoundError extends Error {
  readonly status = 404;
  constructor(message = "Suggestion not found for authenticated shop.") {
    super(message);
    this.name = "SuggestionNotFoundError";
  }
}

/**
 * Explicit allowed state transitions for merchant review actions.
 * Once a suggestion is REJECTED, APPLIED, or APPLY_FAILED, it cannot be
 * re-approved through the review endpoint.
 */
export const ALLOWED_DECISION_TRANSITIONS: Record<
  SuggestionStatus,
  ApprovalDecision[]
> = {
  PENDING: ["APPROVED", "EDITED_APPROVED", "REJECTED"],
  APPROVED: [],
  EDITED_APPROVED: [],
  REJECTED: [],
  APPLIED: [],
  APPLY_FAILED: [],
};

const FIELD_MAX_LENGTHS: Record<string, number> = {
  title: 255,
  seoTitle: 70,
  seoDescription: 170,
  description: 10000,
  highlights: 3000,
  tags: 2000,
  color: 120,
  material: 120,
  fit: 120,
  pattern: 120,
};

export const EditedValueSchema = z.string().trim().min(1, "Edited value cannot be empty.");

export function validateEditedValue(fieldKey: string, value: string): string {
  const parsed = EditedValueSchema.safeParse(value);
  if (!parsed.success) {
    throw new ApprovalTransitionError(
      parsed.error.issues[0]?.message ?? "Invalid edited value.",
    );
  }
  const maxLen = FIELD_MAX_LENGTHS[fieldKey] ?? 5000;
  if (parsed.data.length > maxLen) {
    throw new ApprovalTransitionError(
      `Edited value for "${fieldKey}" exceeds maximum length of ${maxLen} characters.`,
    );
  }
  return parsed.data;
}

export function canTransition(
  currentStatus: SuggestionStatus,
  decision: ApprovalDecision,
): boolean {
  return ALLOWED_DECISION_TRANSITIONS[currentStatus].includes(decision);
}

export function isSuggestionReadyToApply(status: SuggestionStatus): boolean {
  return status === "APPROVED" || status === "EDITED_APPROVED";
}

/**
 * Always returns the final merchant-approved value.
 * If the merchant edited the suggestion, their edited value wins over the AI draft.
 */
export function getFinalApprovedValue(
  suggestion: Pick<AiSuggestion, "status" | "suggestedValue">,
  latestApproval?: Pick<ApprovalRecord, "decision" | "editedValue"> | null,
): string | null {
  if (!isSuggestionReadyToApply(suggestion.status)) {
    return null;
  }
  if (
    suggestion.status === "EDITED_APPROVED" &&
    latestApproval?.editedValue &&
    latestApproval.editedValue.trim().length > 0
  ) {
    return latestApproval.editedValue;
  }
  return suggestion.suggestedValue;
}

export interface ReviewDecisionInput {
  shopId: string;
  suggestionId: string;
  decision: ApprovalDecision;
  editedValue?: string;
}

/**
 * Applies a single merchant review decision inside a database transaction:
 * - Verifies shop ownership
 * - Verifies explicit state transition
 * - Validates editedValue (for EDITED_APPROVED)
 * - Records ApprovalRecord and updates AiSuggestion.status + reviewedAt
 *
 * NOTE: Never writes to Shopify.
 */
export async function applySuggestionDecision(
  input: ReviewDecisionInput,
  db: PrismaClient = defaultDb,
) {
  if (!input.shopId) {
    throw new Error("applySuggestionDecision requires a verified shopId.");
  }

  return db.$transaction(async (tx) => {
    const suggestion = await tx.aiSuggestion.findFirst({
      where: {
        id: input.suggestionId,
        shopId: input.shopId,
      },
    });

    if (!suggestion) {
      throw new SuggestionNotFoundError();
    }

    if (!canTransition(suggestion.status, input.decision)) {
      throw new ApprovalTransitionError(
        `Invalid status transition: cannot move suggestion from ${suggestion.status} to ${input.decision}.`,
      );
    }

    let finalEditedValue: string | null = null;
    if (input.decision === "EDITED_APPROVED") {
      if (input.editedValue === undefined) {
        throw new ApprovalTransitionError(
          "EDITED_APPROVED requires a non-empty editedValue.",
        );
      }
      finalEditedValue = validateEditedValue(
        suggestion.fieldKey,
        input.editedValue,
      );
    }

    const now = new Date();
    const updatedSuggestion = await tx.aiSuggestion.update({
      where: { id: suggestion.id },
      data: {
        status: input.decision,
        reviewedAt: now,
      },
    });

    const approvalRecord = await tx.approvalRecord.create({
      data: {
        shopId: input.shopId,
        suggestionId: suggestion.id,
        decision: input.decision,
        editedValue: finalEditedValue,
        decidedAt: now,
      },
    });

    return {
      suggestion: updatedSuggestion,
      approvalRecord,
      finalValue: getFinalApprovedValue(updatedSuggestion, approvalRecord),
    };
  });
}

/**
 * Applies APPROVE or REJECT to multiple suggestions belonging to the authenticated shop.
 * Reports per-item success and failure without silently failing the whole batch.
 */
export async function applyBulkSuggestionDecision(
  shopId: string,
  suggestionIds: string[],
  decision: "APPROVED" | "REJECTED",
  db: PrismaClient = defaultDb,
) {
  const uniqueIds = Array.from(new Set(suggestionIds.filter(Boolean)));
  let succeeded = 0;
  const failures: Array<{ suggestionId: string; error: string }> = [];

  for (const suggestionId of uniqueIds) {
    try {
      await applySuggestionDecision({ shopId, suggestionId, decision }, db);
      succeeded += 1;
    } catch (err) {
      failures.push({
        suggestionId,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  return { succeeded, failed: failures.length, failures };
}

export interface SuggestionListFilters {
  status?: SuggestionStatus | "ALL";
  fieldKey?: string;
  productId?: string;
  search?: string;
}

export async function listSuggestionsForShop(
  shopId: string,
  filters: SuggestionListFilters = {},
  db: PrismaClient = defaultDb,
) {
  const status = filters.status ?? "ALL";
  const fieldKey = filters.fieldKey?.trim() || "";
  const productId = filters.productId?.trim() || "";
  const search = filters.search?.trim() || "";

  return db.aiSuggestion.findMany({
    where: {
      shopId,
      ...(status !== "ALL" ? { status } : {}),
      ...(fieldKey ? { fieldKey } : {}),
      ...(productId ? { productId } : {}),
      ...(search
        ? {
            OR: [
              { suggestedValue: { contains: search, mode: "insensitive" } },
              { fieldKey: { contains: search, mode: "insensitive" } },
              { product: { title: { contains: search, mode: "insensitive" } } },
            ],
          }
        : {}),
    },
    include: {
      product: {
        select: { id: true, title: true },
      },
      approvalRecords: {
        orderBy: { decidedAt: "desc" },
        take: 1,
      },
    },
    orderBy: [{ status: "asc" }, { createdAt: "desc" }],
    take: 150,
  });
}
