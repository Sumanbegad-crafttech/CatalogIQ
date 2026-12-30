import type { PrismaClient } from "@prisma/client";
import defaultDb from "../db.server";

export interface CatalogReportData {
  productsScanned: number;
  issuesFoundTotal: number;
  issuesResolved: number;
  openIssues: number;
  suggestionsGenerated: number;
  suggestionsApproved: number;
  suggestionsRejected: number;
  suggestionsApplied: number;
  scoreBefore: number | null;
  scoreAfter: number | null;
  scoreDelta: number | null;
  scoreTrend: Array<{
    scanId: string;
    date: string;
    score: number;
    issuesFound: number;
  }>;
  scanHistory: Array<{
    id: string;
    date: string;
    status: string;
    processedProducts: number;
    totalProducts: number;
    issuesFound: number;
    catalogScore: number | null;
  }>;
  updateHistory: Array<{
    id: string;
    date: string;
    productTitle: string;
    fieldKey: string;
    status: string;
    errorMessage: string | null;
  }>;
}

/**
 * Computes all CatalogIQ report metrics strictly from stored PostgreSQL records.
 * Never returns invented or placeholder numbers.
 */
export async function getCatalogReport(
  shopId: string,
  db: PrismaClient = defaultDb,
): Promise<CatalogReportData> {
  const [
    productsScanned,
    issuesFoundTotal,
    issuesResolved,
    openIssues,
    suggestionsGenerated,
    suggestionsApproved,
    suggestionsRejected,
    suggestionsApplied,
    scansAsc,
    recentUpdates,
  ] = await Promise.all([
    db.product.count({
      where: { shopId, deletedAt: null, lastScannedAt: { not: null } },
    }),
    db.auditIssue.count({ where: { shopId } }),
    db.auditIssue.count({ where: { shopId, status: "RESOLVED" } }),
    db.auditIssue.count({ where: { shopId, status: "OPEN" } }),
    db.aiSuggestion.count({ where: { shopId } }),
    db.aiSuggestion.count({
      where: {
        shopId,
        status: { in: ["APPROVED", "EDITED_APPROVED", "APPLIED"] },
      },
    }),
    db.aiSuggestion.count({ where: { shopId, status: "REJECTED" } }),
    db.aiSuggestion.count({ where: { shopId, status: "APPLIED" } }),
    db.auditScan.findMany({
      where: {
        shopId,
        status: { in: ["COMPLETED", "COMPLETED_WITH_ERRORS"] },
      },
      orderBy: { createdAt: "asc" },
      take: 30,
    }),
    db.updateHistory.findMany({
      where: { shopId },
      include: { product: { select: { title: true } } },
      orderBy: { createdAt: "desc" },
      take: 30,
    }),
  ]);

  const scoredScans = scansAsc.filter((s) => s.catalogScore !== null);
  const scoreBefore = scoredScans.length > 0 ? scoredScans[0].catalogScore : null;
  const scoreAfter =
    scoredScans.length > 0
      ? scoredScans[scoredScans.length - 1].catalogScore
      : null;
  const scoreDelta =
    scoreBefore !== null && scoreAfter !== null
      ? Math.round((scoreAfter - scoreBefore) * 10) / 10
      : null;

  return {
    productsScanned,
    issuesFoundTotal,
    issuesResolved,
    openIssues,
    suggestionsGenerated,
    suggestionsApproved,
    suggestionsRejected,
    suggestionsApplied,
    scoreBefore,
    scoreAfter,
    scoreDelta,
    scoreTrend: scoredScans.map((s) => ({
      scanId: s.id,
      date: s.createdAt.toISOString(),
      score: s.catalogScore ?? 0,
      issuesFound: s.issuesFound,
    })),
    scanHistory: [...scansAsc].reverse().map((s) => ({
      id: s.id,
      date: s.createdAt.toISOString(),
      status: s.status,
      processedProducts: s.processedProducts,
      totalProducts: s.totalProducts,
      issuesFound: s.issuesFound,
      catalogScore: s.catalogScore,
    })),
    updateHistory: recentUpdates.map((u) => ({
      id: u.id,
      date: u.createdAt.toISOString(),
      productTitle: u.product.title,
      fieldKey: u.fieldKey,
      status: u.status,
      errorMessage: u.errorMessage,
    })),
  };
}
