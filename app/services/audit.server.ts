import type { PrismaClient, Product, ProductImage, ProductVariant } from "@prisma/client";
import defaultDb from "../db.server";
import {
  ALL_AUDIT_RULES,
  evaluateProductRules,
  type AuditMetafieldInput,
  type AuditProductInput,
  type AuditRule,
} from "../rules";
import {
  calculateCatalogScore,
  calculateProductScore,
} from "./scoring.server";

type DbProductWithRelations = Product & {
  variants: ProductVariant[];
  images: ProductImage[];
};

export function mapDbProductToAuditInput(
  product: DbProductWithRelations,
): AuditProductInput {
  const metafields = Array.isArray(product.metafields)
    ? (product.metafields as unknown as AuditMetafieldInput[])
    : [];

  return {
    id: product.id,
    shopifyProductId: product.shopifyProductId,
    title: product.title,
    descriptionText: product.descriptionText ?? "",
    descriptionHtml: product.descriptionHtml,
    productType: product.productType,
    category: product.category,
    vendor: product.vendor,
    status: product.status,
    tags: product.tags ?? [],
    seoTitle: product.seoTitle,
    seoDescription: product.seoDescription,
    variants: product.variants.map((v) => ({
      title: v.title,
      sku: v.sku,
      barcode: v.barcode,
      price: v.price,
      selectedOptions: Array.isArray(v.selectedOptions)
        ? (v.selectedOptions as Array<{ name: string; value: string }>)
        : [],
    })),
    images: product.images.map((img) => ({
      url: img.url,
      altText: img.altText,
      position: img.position,
    })),
    metafields,
  };
}

export interface RunCatalogAuditOptions {
  db?: PrismaClient;
  rules?: AuditRule[];
  jobId?: string;
  onProgress?: (progress: {
    totalProducts: number;
    processedProducts: number;
    issuesFound: number;
  }) => Promise<void> | void;
}

export interface RunCatalogAuditResult {
  scanId: string;
  status: "COMPLETED" | "COMPLETED_WITH_ERRORS" | "FAILED";
  totalProducts: number;
  processedProducts: number;
  issuesFound: number;
  issuesResolved: number;
  catalogScore: number | null;
  errors: string[];
}

/**
 * Runs a deterministic catalog audit for a single authenticated shop.
 * - Strictly scoped by `shopId`.
 * - One failing product never stops the entire scan.
 * - On re-scan, previously OPEN issues whose rules now pass are marked RESOLVED
 *   (preserving historical records).
 */
export async function runCatalogAudit(
  shopId: string,
  options: RunCatalogAuditOptions = {},
): Promise<RunCatalogAuditResult> {
  if (!shopId) {
    throw new Error("runCatalogAudit requires a verified shopId.");
  }

  const db = options.db ?? defaultDb;
  const rules = options.rules ?? ALL_AUDIT_RULES;
  const errors: string[] = [];

  const scan = await db.auditScan.create({
    data: {
      shopId,
      jobId: options.jobId ?? null,
      status: "RUNNING",
      startedAt: new Date(),
    },
  });

  let totalProducts = 0;
  let processedProducts = 0;
  let issuesFound = 0;
  let issuesResolved = 0;
  const productScores: number[] = [];

  try {
    const products = await db.product.findMany({
      where: { shopId, deletedAt: null },
      include: {
        variants: true,
        images: true,
      },
      orderBy: { createdAt: "asc" },
    });

    totalProducts = products.length;

    await db.auditScan.updateMany({
      where: { id: scan.id, shopId },
      data: { totalProducts },
    });

    for (const product of products) {
      processedProducts += 1;
      try {
        const auditInput = mapDbProductToAuditInput(product);
        const evaluation = evaluateProductRules(auditInput, rules);
        const score = calculateProductScore(evaluation);
        productScores.push(score);

        const failedCodes = new Set(evaluation.issues.map((i) => i.ruleCode));

        // Load previously OPEN issues for this product
        const existingOpen = await db.auditIssue.findMany({
          where: {
            shopId,
            productId: product.id,
            status: "OPEN",
          },
        });

        const existingOpenCodes = new Set(existingOpen.map((i) => i.issueCode));
        const now = new Date();

        // Mark previously OPEN issues as RESOLVED if they now pass
        const resolvedIds = existingOpen
          .filter((i) => !failedCodes.has(i.issueCode))
          .map((i) => i.id);

        if (resolvedIds.length > 0) {
          await db.auditIssue.updateMany({
            where: { id: { in: resolvedIds }, shopId },
            data: { status: "RESOLVED", resolvedAt: now },
          });
          issuesResolved += resolvedIds.length;
        }

        // Create new issues for failed checks not already OPEN (avoid duplicates on re-scan)
        const newIssuesData = evaluation.issues
          .filter((i) => !existingOpenCodes.has(i.ruleCode))
          .map((i) => ({
            shopId,
            productId: product.id,
            scanId: scan.id,
            fieldKey: i.fieldKey,
            issueType: i.severity,
            issueCode: i.ruleCode,
            message: i.message,
            whyFlagged: i.whyFlagged,
            howToFix: i.howToFix,
            source: i.source,
            status: "OPEN" as const,
          }));

        if (newIssuesData.length > 0) {
          await db.auditIssue.createMany({ data: newIssuesData });
        }

        issuesFound += evaluation.issues.length;

        // Persist updated product score and scan timestamp
        await db.product.updateMany({
          where: { id: product.id, shopId },
          data: {
            healthScore: score,
            lastScannedAt: now,
          },
        });
      } catch (prodErr) {
        errors.push(
          `Product ${product.id}: ${prodErr instanceof Error ? prodErr.message : String(prodErr)}`,
        );
      }

      if (options.onProgress) {
        await options.onProgress({
          totalProducts,
          processedProducts,
          issuesFound,
        });
      }

      if (processedProducts % 10 === 0 || processedProducts === totalProducts) {
        await db.auditScan.updateMany({
          where: { id: scan.id, shopId },
          data: {
            totalProducts,
            processedProducts,
            issuesFound,
          },
        });
      }
    }

    const catalogScore = calculateCatalogScore(productScores);
    const finalStatus =
      errors.length > 0 ? "COMPLETED_WITH_ERRORS" : "COMPLETED";

    await db.auditScan.updateMany({
      where: { id: scan.id, shopId },
      data: {
        status: finalStatus,
        totalProducts,
        processedProducts,
        issuesFound,
        catalogScore,
        errorSummary: errors.length > 0 ? errors.slice(0, 10).join(" | ") : null,
        completedAt: new Date(),
      },
    });

    return {
      scanId: scan.id,
      status: finalStatus,
      totalProducts,
      processedProducts,
      issuesFound,
      issuesResolved,
      catalogScore,
      errors,
    };
  } catch (fatalErr) {
    const message =
      fatalErr instanceof Error ? fatalErr.message : String(fatalErr);
    errors.push(message);

    await db.auditScan.updateMany({
      where: { id: scan.id, shopId },
      data: {
        status: "FAILED",
        totalProducts,
        processedProducts,
        issuesFound,
        errorSummary: errors.slice(0, 10).join(" | "),
        completedAt: new Date(),
      },
    });

    return {
      scanId: scan.id,
      status: "FAILED",
      totalProducts,
      processedProducts,
      issuesFound,
      issuesResolved,
      catalogScore: null,
      errors,
    };
  }
}
