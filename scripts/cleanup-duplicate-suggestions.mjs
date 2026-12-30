/**
 * Cleans up duplicate PENDING AI suggestions for the same (shopId, productId, fieldKey).
 * Keeps the newest PENDING row per group and marks older PENDING rows as REJECTED.
 * NEVER touches APPLIED, APPROVED, EDITED_APPROVED, or Shopify data.
 *
 * Usage:
 *   node scripts/cleanup-duplicate-suggestions.mjs           # dry-run (default)
 *   node scripts/cleanup-duplicate-suggestions.mjs --apply   # apply changes
 */
import { PrismaClient } from "@prisma/client";

const apply = process.argv.includes("--apply");
const db = new PrismaClient();

try {
  const pendingRows = await db.aiSuggestion.findMany({
    where: { status: "PENDING" },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    select: {
      id: true,
      shopId: true,
      productId: true,
      fieldKey: true,
      createdAt: true,
      product: { select: { title: true } },
    },
  });

  const seen = new Set();
  const toReject = [];
  for (const row of pendingRows) {
    const key = `${row.shopId}|${row.productId}|${row.fieldKey}`;
    if (seen.has(key)) {
      toReject.push(row);
    } else {
      seen.add(key);
    }
  }

  const appliedCount = await db.aiSuggestion.count({
    where: { status: "APPLIED" },
  });

  console.log(
    JSON.stringify(
      {
        mode: apply ? "APPLY" : "DRY_RUN",
        totalPending: pendingRows.length,
        uniqueNewestKept: seen.size,
        duplicatesToReject: toReject.length,
        appliedRowsUntouched: appliedCount,
        duplicates: toReject.map((r) => ({
          id: r.id,
          product: r.product.title,
          fieldKey: r.fieldKey,
          createdAt: r.createdAt.toISOString(),
        })),
      },
      null,
      2,
    ),
  );

  if (apply && toReject.length > 0) {
    const result = await db.aiSuggestion.updateMany({
      where: {
        id: { in: toReject.map((r) => r.id) },
        status: "PENDING",
      },
      data: {
        status: "REJECTED",
        reviewedAt: new Date(),
      },
    });
    console.log(`Updated ${result.count} duplicate PENDING row(s) to REJECTED.`);
  }
} finally {
  await db.$disconnect();
}
