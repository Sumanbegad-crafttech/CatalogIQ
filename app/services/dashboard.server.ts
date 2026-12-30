import type { IssueType, Prisma, PrismaClient } from "@prisma/client";
import defaultDb from "../db.server";

export type IssueFilterPreset =
  | "all"
  | "with_issues"
  | "missing_descriptions"
  | "missing_attributes"
  | "missing_seo"
  | "variant_inconsistencies"
  | "image_issues";

const FILTER_CODES: Record<IssueFilterPreset, string[] | null> = {
  all: null,
  with_issues: null,
  missing_descriptions: ["DESCRIPTION_MISSING", "DESCRIPTION_TOO_SHORT"],
  missing_attributes: [
    "CATEGORY_MISSING",
    "PRODUCT_TYPE_MISSING",
    "SIZE_MISSING",
    "COLOR_MISSING",
    "MATERIAL_MISSING",
    "FIT_MISSING",
    "PATTERN_MISSING",
  ],
  missing_seo: [
    "SEO_TITLE_MISSING",
    "SEO_DESCRIPTION_MISSING",
    "SEO_LENGTH_WARNING",
  ],
  variant_inconsistencies: [
    "VARIANT_OPTIONS_INCONSISTENT",
    "VARIANT_OPTION_VALUE_EMPTY",
  ],
  image_issues: ["IMAGE_MISSING", "IMAGE_ALT_MISSING"],
};

export interface DashboardMetrics {
  totalProducts: number;
  scannedProducts: number;
  productsWithNoIssues: number;
  productsWithIssues: number;
  openIssues: number;
  errorIssues: number;
  warningIssues: number;
  suggestionIssues: number;
  catalogScore: number | null;
}

export async function getDashboardData(
  shopId: string,
  db: PrismaClient = defaultDb,
) {
  const [
    totalProducts,
    scannedProducts,
    openIssues,
    errorIssues,
    warningIssues,
    suggestionIssues,
    productsWithOpenIssuesRows,
    latestScan,
    scanHistory,
    recentProducts,
    recentJobs,
  ] = await Promise.all([
    db.product.count({ where: { shopId, deletedAt: null } }),
    db.product.count({
      where: { shopId, deletedAt: null, lastScannedAt: { not: null } },
    }),
    db.auditIssue.count({ where: { shopId, status: "OPEN" } }),
    db.auditIssue.count({ where: { shopId, status: "OPEN", issueType: "ERROR" } }),
    db.auditIssue.count({
      where: { shopId, status: "OPEN", issueType: "WARNING" },
    }),
    db.auditIssue.count({
      where: { shopId, status: "OPEN", issueType: "SUGGESTION" },
    }),
    db.auditIssue.findMany({
      where: { shopId, status: "OPEN" },
      distinct: ["productId"],
      select: { productId: true },
    }),
    db.auditScan.findFirst({
      where: { shopId, status: { in: ["COMPLETED", "COMPLETED_WITH_ERRORS"] } },
      orderBy: { createdAt: "desc" },
    }),
    db.auditScan.findMany({
      where: { shopId },
      orderBy: { createdAt: "desc" },
      take: 10,
    }),
    db.product.findMany({
      where: { shopId, deletedAt: null, lastScannedAt: { not: null } },
      orderBy: { lastScannedAt: "desc" },
      take: 8,
      include: {
        _count: {
          select: {
            auditIssues: { where: { status: "OPEN" } },
          },
        },
      },
    }),
    db.backgroundJob.findMany({
      where: { shopId },
      orderBy: { createdAt: "desc" },
      take: 8,
    }),
  ]);

  const productsWithIssues = productsWithOpenIssuesRows.length;
  const productsWithNoIssues = Math.max(0, scannedProducts - productsWithIssues);

  const metrics: DashboardMetrics = {
    totalProducts,
    scannedProducts,
    productsWithNoIssues,
    productsWithIssues,
    openIssues,
    errorIssues,
    warningIssues,
    suggestionIssues,
    catalogScore: latestScan?.catalogScore ?? null,
  };

  return {
    metrics,
    latestScan,
    scanHistory,
    recentProducts,
    recentJobs,
  };
}

export interface ProductListFilters {
  search?: string;
  filter?: IssueFilterPreset;
  severity?: IssueType | "ALL";
  page?: number;
  pageSize?: number;
}

export async function getFilteredProducts(
  shopId: string,
  filters: ProductListFilters = {},
  db: PrismaClient = defaultDb,
) {
  const page = Math.max(1, filters.page ?? 1);
  const pageSize = Math.min(50, Math.max(5, filters.pageSize ?? 20));
  const search = filters.search?.trim() ?? "";
  const filter = filters.filter ?? "all";
  const severity = filters.severity ?? "ALL";

  const where: Prisma.ProductWhereInput = {
    shopId,
    deletedAt: null,
  };

  if (search) {
    where.OR = [
      { title: { contains: search, mode: "insensitive" } },
      { productType: { contains: search, mode: "insensitive" } },
      { vendor: { contains: search, mode: "insensitive" } },
    ];
  }

  const issueCodes = FILTER_CODES[filter];
  const requiresIssueMatch =
    filter === "with_issues" || issueCodes !== null || severity !== "ALL";

  if (requiresIssueMatch) {
    where.auditIssues = {
      some: {
        shopId,
        status: "OPEN",
        ...(issueCodes ? { issueCode: { in: issueCodes } } : {}),
        ...(severity !== "ALL" ? { issueType: severity } : {}),
      },
    };
  }

  const matchingProducts = await db.product.findMany({
    where,
    include: {
      auditIssues: {
        where: { status: "OPEN" },
        select: {
          id: true,
          issueType: true,
          issueCode: true,
          fieldKey: true,
          message: true,
          whyFlagged: true,
        },
      },
      _count: {
        select: { variants: true, images: true },
      },
    },
  });

  // Sort by errors DESC, then warnings DESC, then lowest healthScore first
  const sorted = matchingProducts
    .map((p) => {
      const errorCount = p.auditIssues.filter(
        (i) => i.issueType === "ERROR",
      ).length;
      const warningCount = p.auditIssues.filter(
        (i) => i.issueType === "WARNING",
      ).length;
      const suggestionCount = p.auditIssues.filter(
        (i) => i.issueType === "SUGGESTION",
      ).length;
      return { p, errorCount, warningCount, suggestionCount };
    })
    .sort((a, b) => {
      if (b.errorCount !== a.errorCount) return b.errorCount - a.errorCount;
      if (b.warningCount !== a.warningCount) return b.warningCount - a.warningCount;
      const scoreA = a.p.healthScore ?? Number.POSITIVE_INFINITY;
      const scoreB = b.p.healthScore ?? Number.POSITIVE_INFINITY;
      if (scoreA !== scoreB) return scoreA - scoreB;
      return b.p.updatedAt.getTime() - a.p.updatedAt.getTime();
    });

  const totalCount = sorted.length;
  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
  const paged = sorted.slice((page - 1) * pageSize, page * pageSize);

  return {
    products: paged.map(({ p, errorCount, warningCount, suggestionCount }) => {
      return {
        id: p.id,
        shopifyProductId: p.shopifyProductId,
        title: p.title,
        status: p.status,
        productType: p.productType,
        healthScore: p.healthScore,
        lastScannedAt: p.lastScannedAt ? p.lastScannedAt.toISOString() : null,
        variantCount: p._count.variants,
        imageCount: p._count.images,
        errorCount,
        warningCount,
        suggestionCount,
        totalOpenIssues: p.auditIssues.length,
        openIssues: p.auditIssues,
      };
    }),
    totalCount,
    page,
    pageSize,
    totalPages,
  };
}

export async function getProductDetailForShop(
  shopId: string,
  productId: string,
  db: PrismaClient = defaultDb,
) {
  return db.product.findFirst({
    where: {
      id: productId,
      shopId,
      deletedAt: null,
    },
    include: {
      variants: { orderBy: { createdAt: "asc" } },
      images: { orderBy: { position: "asc" } },
      auditIssues: {
        orderBy: [{ status: "asc" }, { issueType: "asc" }, { createdAt: "desc" }],
      },
    },
  });
}

/**
 * Extracts the numeric Shopify Product ID from a GID for Admin deep linking.
 * Example: "gid://shopify/Product/123456789" -> "123456789"
 */
export function buildShopifyAdminProductUrl(
  shopDomain: string,
  shopifyProductId: string,
): string | null {
  const storeHandle = shopDomain.replace(/\.myshopify\.com$/i, "").trim();
  const match = shopifyProductId.match(/(\d+)$/);
  if (!storeHandle || !match) return null;
  return `https://admin.shopify.com/store/${storeHandle}/products/${match[1]}`;
}
