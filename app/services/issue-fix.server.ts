import type { PrismaClient } from "@prisma/client";
import defaultDb from "../db.server";
import {
  evaluateProductRules,
} from "../rules";
import {
  calculateCatalogScore,
  calculateProductScore,
} from "./scoring.server";
import { mapDbProductToAuditInput } from "./audit.server";
import {
  fetchSingleProduct,
  type AdminGraphQLClient,
} from "./shopify.server";
import { upsertShopifyProduct } from "./product-sync.server";
import {
  applyFieldToShopify,
} from "./product-update.server";
import {
  validateEditedValue,
} from "./approval.server";

export type IssueFixKind = "AI" | "MANUAL" | "OPEN_SHOPIFY";

export interface IssueFixActionInfo {
  kind: IssueFixKind;
  fieldKey: string;
  buttonLabel: string;
  instruction?: string;
}

const AI_FIXABLE_CODES = new Set([
  "TITLE_MISSING",
  "TITLE_TOO_SHORT",
  "DESCRIPTION_MISSING",
  "DESCRIPTION_TOO_SHORT",
  "SEO_TITLE_MISSING",
  "SEO_DESCRIPTION_MISSING",
  "SEO_LENGTH_WARNING",
  "TAGS_MISSING",
  "TAGS_INCONSISTENT",
]);

const MANUAL_FIXABLE_CODES = new Set([
  "MATERIAL_MISSING",
  "SIZE_MISSING",
  "COLOR_MISSING",
  "FIT_MISSING",
  "PATTERN_MISSING",
  "PRODUCT_TYPE_MISSING",
]);

const OPEN_SHOPIFY_INSTRUCTIONS: Record<string, string> = {
  IMAGE_MISSING:
    "Upload at least one clear product photo under Media in Shopify Admin.",
  IMAGE_ALT_MISSING:
    "Click the product photo in Shopify Admin and add a short description in Alt text.",
  CATEGORY_MISSING:
    "Pick the matching standardized category under Product category in Shopify Admin.",
  VARIANT_OPTION_VALUE_EMPTY:
    "Fill in the blank option value under Variants in Shopify Admin.",
  VARIANT_OPTIONS_INCONSISTENT:
    "Standardize duplicate size or color spellings (e.g. M vs Medium) under Variants in Shopify Admin.",
};

/**
 * Pure deterministic mapping deciding the safest fix action for any audit issue.
 * Unknown factual attributes are NEVER guessed by AI — they require manual entry.
 */
export function getFixActionForIssue(
  issueCode: string,
  fieldKey: string,
): IssueFixActionInfo {
  if (AI_FIXABLE_CODES.has(issueCode)) {
    const normalizedField =
      fieldKey === "seo" ? "seoTitle" : fieldKey;
    return {
      kind: "AI",
      fieldKey: normalizedField,
      buttonLabel: "Generate suggestion",
    };
  }

  if (MANUAL_FIXABLE_CODES.has(issueCode)) {
    return {
      kind: "MANUAL",
      fieldKey,
      buttonLabel: "Save and apply",
    };
  }

  return {
    kind: "OPEN_SHOPIFY",
    fieldKey,
    buttonLabel: "Open in Shopify",
    instruction:
      OPEN_SHOPIFY_INSTRUCTIONS[issueCode] ??
      "Open this product in Shopify Admin to update this field.",
  };
}

export interface IssueGroupSummary {
  issueCode: string;
  fieldKey: string;
  severity: "ERROR" | "WARNING" | "SUGGESTION";
  label: string;
  productCount: number;
  filterPreset: string;
  bulkFields: string[];
}

const ISSUE_GROUP_META: Record<
  string,
  { label: string; filterPreset: string; bulkFields: string[] }
> = {
  TITLE_MISSING: { label: "Missing title", filterPreset: "with_issues", bulkFields: ["title"] },
  TITLE_TOO_SHORT: { label: "Short title", filterPreset: "with_issues", bulkFields: ["title"] },
  DESCRIPTION_MISSING: { label: "Missing description", filterPreset: "missing_descriptions", bulkFields: ["description"] },
  DESCRIPTION_TOO_SHORT: { label: "Short description", filterPreset: "missing_descriptions", bulkFields: ["description"] },
  SEO_TITLE_MISSING: { label: "Missing search title", filterPreset: "missing_seo", bulkFields: ["seoTitle"] },
  SEO_DESCRIPTION_MISSING: { label: "Missing search description", filterPreset: "missing_seo", bulkFields: ["seoDescription"] },
  SEO_LENGTH_WARNING: { label: "Search text too long", filterPreset: "missing_seo", bulkFields: ["seoTitle", "seoDescription"] },
  TAGS_MISSING: { label: "Missing tags", filterPreset: "with_issues", bulkFields: ["tags"] },
  TAGS_INCONSISTENT: { label: "Inconsistent tags", filterPreset: "with_issues", bulkFields: ["tags"] },
  IMAGE_MISSING: { label: "Missing product photo", filterPreset: "image_issues", bulkFields: [] },
  IMAGE_ALT_MISSING: { label: "Missing photo alt text", filterPreset: "image_issues", bulkFields: [] },
  CATEGORY_MISSING: { label: "Missing category", filterPreset: "missing_attributes", bulkFields: [] },
  PRODUCT_TYPE_MISSING: { label: "Missing product type", filterPreset: "missing_attributes", bulkFields: [] },
  VARIANT_OPTION_VALUE_EMPTY: { label: "Blank variant option", filterPreset: "variant_inconsistencies", bulkFields: [] },
  VARIANT_OPTIONS_INCONSISTENT: { label: "Size / color mismatch", filterPreset: "variant_inconsistencies", bulkFields: [] },
  SIZE_MISSING: { label: "Missing size", filterPreset: "missing_attributes", bulkFields: [] },
  COLOR_MISSING: { label: "Missing color", filterPreset: "missing_attributes", bulkFields: ["color"] },
  MATERIAL_MISSING: { label: "Missing material", filterPreset: "missing_attributes", bulkFields: ["material"] },
  FIT_MISSING: { label: "Missing fit", filterPreset: "missing_attributes", bulkFields: ["fit"] },
  PATTERN_MISSING: { label: "Missing pattern", filterPreset: "missing_attributes", bulkFields: ["pattern"] },
};

export async function getIssuesGroupedByType(
  shopId: string,
  db: PrismaClient = defaultDb,
): Promise<IssueGroupSummary[]> {
  const openIssues = await db.auditIssue.findMany({
    where: { shopId, status: "OPEN" },
    select: {
      issueCode: true,
      fieldKey: true,
      issueType: true,
      productId: true,
    },
  });

  const groups = new Map<
    string,
    {
      issueCode: string;
      fieldKey: string;
      severity: "ERROR" | "WARNING" | "SUGGESTION";
      productIds: Set<string>;
    }
  >();

  for (const issue of openIssues) {
    const existing = groups.get(issue.issueCode);
    if (existing) {
      existing.productIds.add(issue.productId);
    } else {
      groups.set(issue.issueCode, {
        issueCode: issue.issueCode,
        fieldKey: issue.fieldKey,
        severity: issue.issueType,
        productIds: new Set([issue.productId]),
      });
    }
  }

  return Array.from(groups.values())
    .map((g) => {
      const meta = ISSUE_GROUP_META[g.issueCode] ?? {
        label: g.fieldKey,
        filterPreset: "with_issues",
        bulkFields: [],
      };
      return {
        issueCode: g.issueCode,
        fieldKey: g.fieldKey,
        severity: g.severity,
        label: meta.label,
        productCount: g.productIds.size,
        filterPreset: meta.filterPreset,
        bulkFields: meta.bulkFields,
      };
    })
    .sort((a, b) => b.productCount - a.productCount);
}

/**
 * Re-runs deterministic rules for ONE shop-scoped product, resolves fixed
 * OPEN issues, updates Product.healthScore, and recalculates catalogScore on
 * the latest completed AuditScan.
 */
export async function rescoreSingleProduct(
  shopId: string,
  productId: string,
  db: PrismaClient = defaultDb,
): Promise<{
  productScore: number;
  catalogScore: number | null;
  resolvedCount: number;
  remainingOpenCount: number;
}> {
  const product = await db.product.findFirst({
    where: { id: productId, shopId, deletedAt: null },
    include: { variants: true, images: true },
  });

  if (!product) {
    throw new Error("Product not found for authenticated shop.");
  }

  const evaluation = evaluateProductRules(mapDbProductToAuditInput(product));
  const productScore = calculateProductScore(evaluation);
  const failedCodes = new Set(evaluation.issues.map((i) => i.ruleCode));
  const now = new Date();

  const existingOpen = await db.auditIssue.findMany({
    where: { shopId, productId: product.id, status: "OPEN" },
  });

  const resolvedIds = existingOpen
    .filter((i) => !failedCodes.has(i.issueCode))
    .map((i) => i.id);

  if (resolvedIds.length > 0) {
    await db.auditIssue.updateMany({
      where: { id: { in: resolvedIds }, shopId },
      data: { status: "RESOLVED", resolvedAt: now },
    });
  }

  await db.product.updateMany({
    where: { id: product.id, shopId },
    data: { healthScore: productScore, lastScannedAt: now },
  });

  // Update catalogScore on the latest completed scan using all scanned products
  const allProducts = await db.product.findMany({
    where: { shopId, deletedAt: null, healthScore: { not: null } },
    select: { healthScore: true },
  });
  const catalogScore = calculateCatalogScore(
    allProducts.map((p) => p.healthScore ?? 0),
  );

  const latestScan = await db.auditScan.findFirst({
    where: { shopId, status: { in: ["COMPLETED", "COMPLETED_WITH_ERRORS"] } },
    orderBy: { createdAt: "desc" },
  });

  if (latestScan && catalogScore !== null) {
    await db.auditScan.update({
      where: { id: latestScan.id },
      data: { catalogScore },
    });
  }

  const remainingOpenCount = existingOpen.length - resolvedIds.length;

  return {
    productScore,
    catalogScore,
    resolvedCount: resolvedIds.length,
    remainingOpenCount,
  };
}

export interface ManualFixInput {
  shopId: string;
  productId: string;
  fieldKey: string;
  value: string;
  confirmed: boolean;
  admin: AdminGraphQLClient;
  db?: PrismaClient;
}

/**
 * Applies a merchant-entered manual value to Shopify through the same safe
 * update path, records UpdateHistory with previousValue, and re-scores the product.
 *
 * SAFETY:
 * - Rejects if `confirmed !== true`.
 * - Rejects cross-shop product access.
 * - Rejects empty/overlong values.
 */
export async function applyManualFieldFix(input: ManualFixInput) {
  const db = input.db ?? defaultDb;

  if (!input.confirmed) {
    throw new Error("Manual fix requires explicit merchant confirmation before writing to Shopify.");
  }

  const product = await db.product.findFirst({
    where: { id: input.productId, shopId: input.shopId, deletedAt: null },
  });

  if (!product) {
    throw new Error("Product not found for authenticated shop.");
  }

  const validatedValue = validateEditedValue(input.fieldKey, input.value);

  const currentProduct = await fetchSingleProduct(
    input.admin,
    product.shopifyProductId,
  );

  let previousValue: string | null = null;
  if (currentProduct) {
    if (input.fieldKey === "productType") {
      previousValue = currentProduct.productType;
    } else if (["color", "material", "fit", "pattern", "size"].includes(input.fieldKey)) {
      const mf = currentProduct.metafields.find(
        (m) => m.namespace === "custom" && m.key === input.fieldKey,
      );
      previousValue = mf?.value ?? null;
    }
  }

  let mutationOk = false;
  let errorMessage: string | undefined;

  if (input.fieldKey === "productType") {
    const res = await input.admin.graphql(
      `#graphql
        mutation CatalogIQUpdateProductType($input: ProductInput!) {
          productUpdate(input: $input) {
            product { id productType }
            userErrors { field message }
          }
        }`,
      {
        variables: {
          input: { id: product.shopifyProductId, productType: validatedValue },
        },
      },
    );
    const body = (await res.json()) as {
      errors?: Array<{ message: string }>;
      data?: { productUpdate?: { userErrors?: Array<{ message: string }> } };
    };
    if (body.errors?.length) {
      errorMessage = body.errors.map((e) => e.message).join("; ");
    } else if (body.data?.productUpdate?.userErrors?.length) {
      errorMessage = body.data.productUpdate.userErrors
        .map((e) => e.message)
        .join("; ");
    } else {
      mutationOk = true;
    }
  } else {
    const res = await applyFieldToShopify(
      input.admin,
      product.shopifyProductId,
      input.fieldKey,
      validatedValue,
      currentProduct,
    );
    mutationOk = res.ok;
    errorMessage = res.errorMessage;
  }

  await db.updateHistory.create({
    data: {
      shopId: input.shopId,
      productId: product.id,
      fieldKey: input.fieldKey,
      previousValue,
      newValue: validatedValue,
      status: mutationOk ? "SUCCESS" : "FAILED",
      errorMessage: errorMessage ?? null,
      shopifyMeta: { source: "manual_fix" },
    },
  });

  if (!mutationOk) {
    throw new Error(errorMessage ?? "Shopify did not accept this change.");
  }

  // Reconcile local product copy & re-score
  try {
    const refreshed = await fetchSingleProduct(
      input.admin,
      product.shopifyProductId,
    );
    if (refreshed) {
      await upsertShopifyProduct(input.shopId, refreshed, db);
    }
  } catch {
    // Non-fatal reconciliation failure
  }

  const rescore = await rescoreSingleProduct(input.shopId, product.id, db);

  return {
    ok: true,
    previousValue,
    newValue: validatedValue,
    ...rescore,
  };
}
