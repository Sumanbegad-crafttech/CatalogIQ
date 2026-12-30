/**
 * CatalogIQ AI Enrichment Service (Server-Side Only)
 *
 * SAFETY INVARIANTS:
 * - This module NEVER imports Shopify Admin clients or performs Shopify writes.
 * - Every suggestion is saved with status = "PENDING" for explicit merchant review.
 * - Every AI response is strictly validated with Zod; unvalidated output is never saved.
 * - Unsupported factual claims are flagged with evidenceStatus = "NEEDS_CONFIRMATION".
 */
import type { EvidenceStatus, PrismaClient } from "@prisma/client";
import defaultDb from "../db.server";
import {
  AiEnrichmentOutputSchema,
  DEFAULT_ENRICHABLE_FIELDS,
  type AiEnrichmentOutput,
  type EnrichableField,
} from "../schemas/ai-enrichment.schema";
import {
  SYSTEM_PROMPT,
  buildEnrichmentPrompt,
  buildRepairPrompt,
  detectUnsupportedClaims,
  stripCodeFences,
  type MerchantPromptInstructions,
  type PromptProductInput,
} from "./ai-prompt.server";
import {
  AIProviderError,
  getConfiguredAIProvider,
  type AIProvider,
} from "./ai-provider.server";
import { assertAiRequestLimit, PlanLimitError } from "./billing.server";

export interface UsageAllowanceResult {
  allowed: boolean;
  reason?: string;
}

/**
 * Server-enforced AI allowance check before every AI request.
 * Cannot be bypassed by calling routes, actions, or jobs directly.
 */
export async function checkAiUsageAllowance(
  shopId: string,
  db: PrismaClient = defaultDb,
): Promise<UsageAllowanceResult> {
  if (!shopId) {
    return { allowed: false, reason: "Missing authenticated shop." };
  }
  try {
    await assertAiRequestLimit(shopId, 1, db);
    return { allowed: true };
  } catch (err) {
    if (err instanceof PlanLimitError) {
      return { allowed: false, reason: err.message };
    }
    throw err;
  }
}

function getBillingPeriodBounds(now = new Date()): {
  periodStart: Date;
  periodEnd: Date;
} {
  const periodStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const periodEnd = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
  return { periodStart, periodEnd };
}

export interface ParsedAiResult {
  data: AiEnrichmentOutput;
  provider: string;
  model: string;
  tokensUsed: number;
  repaired: boolean;
}

/**
 * Calls the AI provider, strips code fences safely, validates against the strict
 * Zod schema, and retries ONCE with a repair prompt if JSON or schema validation fails.
 */
export async function generateValidatedEnrichment(
  provider: AIProvider,
  product: PromptProductInput,
  requestedFields: EnrichableField[],
  instructions: MerchantPromptInstructions = {},
): Promise<ParsedAiResult> {
  const userPrompt = buildEnrichmentPrompt(
    product,
    requestedFields,
    instructions,
  );

  const first = await provider.generateStructured({
    systemPrompt: SYSTEM_PROMPT,
    userPrompt,
  });

  let tokensUsed = first.tokensUsed ?? 0;

  const firstAttempt = parseAndValidate(first.rawText);
  if (firstAttempt.ok) {
    return {
      data: firstAttempt.data,
      provider: first.provider,
      model: first.model,
      tokensUsed,
      repaired: false,
    };
  }

  // Retry once with repair prompt
  const second = await provider.generateStructured({
    systemPrompt: SYSTEM_PROMPT,
    userPrompt: buildRepairPrompt(first.rawText, firstAttempt.error),
  });
  tokensUsed += second.tokensUsed ?? 0;

  const secondAttempt = parseAndValidate(second.rawText);
  if (secondAttempt.ok) {
    return {
      data: secondAttempt.data,
      provider: second.provider,
      model: second.model,
      tokensUsed,
      repaired: true,
    };
  }

  throw new AIProviderError(
    "MALFORMED_OUTPUT",
    `AI output failed schema validation after repair attempt: ${secondAttempt.error}`,
    { retryable: false },
  );
}

function parseAndValidate(
  rawText: string,
): { ok: true; data: AiEnrichmentOutput } | { ok: false; error: string } {
  const cleaned = stripCodeFences(rawText);

  let parsed: unknown;
  try {
    parsed = JSON.parse(cleaned);
  } catch (err) {
    return {
      ok: false,
      error: `Invalid JSON: ${err instanceof Error ? err.message : String(err)}`,
    };
  }

  const result = AiEnrichmentOutputSchema.safeParse(parsed);
  if (!result.success) {
    const summary = result.error.issues
      .map((i) => `${i.path.join(".") || "root"}: ${i.message}`)
      .join("; ");
    return { ok: false, error: summary };
  }

  return { ok: true, data: result.data };
}

export interface GenerateSuggestionsOptions {
  db?: PrismaClient;
  provider?: AIProvider;
  requestedFields?: EnrichableField[];
  instructions?: MerchantPromptInstructions;
}

export interface GenerateSuggestionsResult {
  productId: string;
  savedCount: number;
  suggestionIds: string[];
  skippedFields: string[];
  skippedNoOpFields: string[];
  repaired: boolean;
  unsupportedFields: string[];
}

/**
 * Normalizes a field value for equality comparison (trim, lowercase, collapse spaces;
 * for tags, splits on commas, trims, deduplicates, and sorts alphabetically).
 */
export function normalizeSuggestionValue(
  fieldKey: string,
  value: string | null | undefined,
): string {
  if (value === null || value === undefined) return "";
  const cleaned = value.trim().toLowerCase().replace(/\s+/g, " ");
  if (fieldKey === "tags") {
    return Array.from(
      new Set(
        cleaned
          .split(",")
          .map((t) => t.trim())
          .filter(Boolean),
      ),
    )
      .sort()
      .join(", ");
  }
  return cleaned;
}

export function isNoOpSuggestion(
  fieldKey: string,
  originalValue: string | null | undefined,
  suggestedValue: string | null | undefined,
): boolean {
  return (
    normalizeSuggestionValue(fieldKey, originalValue) ===
    normalizeSuggestionValue(fieldKey, suggestedValue)
  );
}

const FIELD_HUMAN_LABELS: Record<string, string> = {
  title: "title",
  description: "description",
  highlights: "highlights",
  seoTitle: "search title",
  seoDescription: "search description",
  tags: "tags",
  color: "color",
  material: "material",
  fit: "fit",
  pattern: "pattern",
};

function buildFieldExplanation(
  productTitle: string,
  fieldKey: string,
  originalValue: string | null,
  suggestedValue: string,
  aiFieldExplanation?: string,
): string {
  const provided = aiFieldExplanation?.trim();
  if (provided) return provided;

  const label = FIELD_HUMAN_LABELS[fieldKey] ?? fieldKey;
  const orig = originalValue?.trim() ?? "";
  const next = suggestedValue.trim();

  if (!orig) {
    return `Added a ${label} for "${productTitle}" using only existing product details (${next.length} chars).`;
  }
  if (fieldKey === "tags") {
    const oldCount = orig.split(",").filter((t) => t.trim()).length;
    const newCount = next.split(",").filter((t) => t.trim()).length;
    return `Updated tags for "${productTitle}" (${oldCount} → ${newCount} tags) to make filtering and discovery cleaner.`;
  }
  return `Rewrote the ${label} for "${productTitle}" (${orig.length} → ${next.length} chars) for clearer, more complete product details.`;
}

/**
 * Generates validated AI suggestions for one shop-scoped product and saves them
 * as PENDING records. Never writes to Shopify.
 */
export async function generateSuggestionsForProduct(
  shopId: string,
  productId: string,
  options: GenerateSuggestionsOptions = {},
): Promise<GenerateSuggestionsResult> {
  if (!shopId) {
    throw new Error("generateSuggestionsForProduct requires a verified shopId.");
  }

  const db = options.db ?? defaultDb;
  const rawFields = options.requestedFields ?? DEFAULT_ENRICHABLE_FIELDS;
  const requestedFields = Array.from(new Set(rawFields));

  const allowance = await checkAiUsageAllowance(shopId, db);
  if (!allowance.allowed) {
    throw new AIProviderError(
      "PROVIDER_ERROR",
      allowance.reason ?? "AI usage allowance exceeded.",
      { retryable: false },
    );
  }

  // Strictly verify product ownership before calling AI or saving anything
  const product = await db.product.findFirst({
    where: { id: productId, shopId, deletedAt: null },
    include: { variants: true },
  });

  if (!product) {
    throw new Error("Product not found for authenticated shop.");
  }

  // Skip fields that already have an open suggestion (PENDING/APPROVED/EDITED_APPROVED)
  const existingOpen = await db.aiSuggestion.findMany({
    where: {
      shopId,
      productId: product.id,
      fieldKey: { in: requestedFields },
      status: { in: ["PENDING", "APPROVED", "EDITED_APPROVED"] },
    },
    select: { fieldKey: true },
  });
  const openFieldSet = new Set(existingOpen.map((s) => s.fieldKey));
  const fieldsToGenerate = requestedFields.filter((f) => !openFieldSet.has(f));
  const skippedFields = requestedFields.filter((f) => openFieldSet.has(f));

  if (fieldsToGenerate.length === 0) {
    return {
      productId: product.id,
      savedCount: 0,
      suggestionIds: [],
      skippedFields,
      skippedNoOpFields: [],
      repaired: false,
      unsupportedFields: [],
    };
  }

  const promptInput: PromptProductInput = {
    title: product.title,
    descriptionText: product.descriptionText ?? "",
    productType: product.productType,
    category: product.category,
    vendor: product.vendor,
    tags: product.tags ?? [],
    variants: product.variants.map((v) => ({
      selectedOptions: Array.isArray(v.selectedOptions)
        ? (v.selectedOptions as Array<{ name: string; value: string }>)
        : [],
    })),
    metafields: Array.isArray(product.metafields)
      ? (product.metafields as Array<{
          namespace: string;
          key: string;
          value: string;
        }>)
      : [],
  };

  const provider = options.provider ?? getConfiguredAIProvider();
  const validated = await generateValidatedEnrichment(
    provider,
    promptInput,
    fieldsToGenerate,
    options.instructions,
  );

  const output = validated.data;
  const skippedNoOpFields: string[] = [];
  const rowsToCreate: Array<{
    fieldKey: string;
    originalValue: string | null;
    suggestedValue: string;
    explanation: string;
    evidenceStatus: EvidenceStatus;
    evidenceMetadata: object;
  }> = [];

  const pushIfChanged = (row: {
    fieldKey: string;
    originalValue: string | null;
    suggestedValue: string;
    evidenceStatus: EvidenceStatus;
    evidenceMetadata: object;
  }) => {
    if (isNoOpSuggestion(row.fieldKey, row.originalValue, row.suggestedValue)) {
      skippedNoOpFields.push(row.fieldKey);
      return;
    }
    rowsToCreate.push({
      ...row,
      explanation: buildFieldExplanation(
        product.title,
        row.fieldKey,
        row.originalValue,
        row.suggestedValue,
        output.fieldExplanations?.[row.fieldKey],
      ),
    });
  };

  const maybePushTextField = (
    fieldKey: EnrichableField,
    originalValue: string | null,
    suggestedValue: string | null,
  ) => {
    if (!fieldsToGenerate.includes(fieldKey) || !suggestedValue) return;
    const unsupportedClaims = detectUnsupportedClaims(
      suggestedValue,
      promptInput,
    );
    const evidenceStatus: EvidenceStatus =
      unsupportedClaims.length > 0 ? "NEEDS_CONFIRMATION" : "SUPPORTED";

    pushIfChanged({
      fieldKey,
      originalValue,
      suggestedValue,
      evidenceStatus,
      evidenceMetadata: {
        unsupportedClaims,
        unsupportedFields: output.unsupportedFields,
      },
    });
  };

  maybePushTextField("title", product.title, output.title);
  maybePushTextField("description", product.descriptionText, output.description);
  if (fieldsToGenerate.includes("highlights") && output.highlights.length > 0) {
    const joined = output.highlights.map((h) => `• ${h}`).join("\n");
    const claims = detectUnsupportedClaims(joined, promptInput);
    pushIfChanged({
      fieldKey: "highlights",
      originalValue: null,
      suggestedValue: joined,
      evidenceStatus: claims.length > 0 ? "NEEDS_CONFIRMATION" : "SUPPORTED",
      evidenceMetadata: { unsupportedClaims: claims },
    });
  }
  maybePushTextField("seoTitle", product.seoTitle, output.seoTitle);
  maybePushTextField(
    "seoDescription",
    product.seoDescription,
    output.seoDescription,
  );
  if (fieldsToGenerate.includes("tags") && output.tags.length > 0) {
    const joinedTags = output.tags.join(", ");
    const claims = detectUnsupportedClaims(joinedTags, promptInput);
    pushIfChanged({
      fieldKey: "tags",
      originalValue: product.tags.length > 0 ? product.tags.join(", ") : null,
      suggestedValue: joinedTags,
      evidenceStatus: claims.length > 0 ? "NEEDS_CONFIRMATION" : "SUPPORTED",
      evidenceMetadata: { unsupportedClaims: claims },
    });
  }

  for (const attrKey of ["color", "material", "fit", "pattern"] as const) {
    if (!fieldsToGenerate.includes(attrKey)) continue;
    const attr = output.attributes[attrKey];
    if (!attr.value) continue;

    const claims = detectUnsupportedClaims(attr.value, promptInput);
    const evidenceStatus: EvidenceStatus =
      !attr.evidence || claims.length > 0 ? "NEEDS_CONFIRMATION" : "SUPPORTED";

    pushIfChanged({
      fieldKey: attrKey,
      originalValue: null,
      suggestedValue: attr.value,
      evidenceStatus,
      evidenceMetadata: {
        source: attr.evidence,
        unsupportedClaims: claims,
      },
    });
  }

  const suggestionIds: string[] = [];
  for (const row of rowsToCreate) {
    const created = await db.aiSuggestion.create({
      data: {
        shopId,
        productId: product.id,
        fieldKey: row.fieldKey,
        originalValue: row.originalValue,
        suggestedValue: row.suggestedValue,
        explanation: row.explanation,
        evidenceMetadata: row.evidenceMetadata,
        evidenceStatus: row.evidenceStatus,
        status: "PENDING",
        provider: validated.provider,
        model: validated.model,
      },
    });
    suggestionIds.push(created.id);
  }

  // Record usage metrics for billing/limits in Phase 9
  const { periodStart, periodEnd } = getBillingPeriodBounds();
  await db.usageRecord.createMany({
    data: [
      {
        shopId,
        usageType: "AI_REQUEST",
        quantity: 1,
        periodStart,
        periodEnd,
        metadata: { productId: product.id, provider: validated.provider, model: validated.model },
      },
      {
        shopId,
        usageType: "AI_FIELDS_GENERATED",
        quantity: rowsToCreate.length,
        periodStart,
        periodEnd,
        metadata: { productId: product.id },
      },
      ...(validated.tokensUsed > 0
        ? [
            {
              shopId,
              usageType: "AI_TOKENS" as const,
              quantity: validated.tokensUsed,
              periodStart,
              periodEnd,
              metadata: { productId: product.id },
            },
          ]
        : []),
    ],
  });

  return {
    productId: product.id,
    savedCount: suggestionIds.length,
    suggestionIds,
    skippedFields,
    skippedNoOpFields,
    repaired: validated.repaired,
    unsupportedFields: output.unsupportedFields,
  };
}
