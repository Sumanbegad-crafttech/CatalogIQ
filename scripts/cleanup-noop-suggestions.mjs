/**
 * Finds and optionally rejects PENDING AI suggestions whose proposed value
 * equals the existing value after normalization (trim, case, tag order).
 * NEVER touches APPLIED, APPROVED, EDITED_APPROVED, or Shopify data.
 *
 * Usage:
 *   node scripts/cleanup-noop-suggestions.mjs           # dry-run (default)
 *   node scripts/cleanup-noop-suggestions.mjs --apply   # mark matching PENDING as REJECTED
 */
import { PrismaClient } from "@prisma/client";

const apply = process.argv.includes("--apply");
const db = new PrismaClient();

function normalizeValue(fieldKey, value) {
  if (value === null || value === undefined) return "";
  const trimmed = String(value).trim().toLowerCase().replace(/\s+/g, " ");
  if (fieldKey === "tags") {
    return Array.from(
      new Set(
        trimmed
          .split(",")
          .map((t) => t.trim())
          .filter(Boolean),
      ),
    )
      .sort()
      .join(", ");
  }
  return trimmed;
}

try {
  const pendingRows = await db.aiSuggestion.findMany({
    where: { status: "PENDING" },
    select: {
      id: true,
      fieldKey: true,
      originalValue: true,
      suggestedValue: true,
      product: { select: { title: true } },
    },
  });

  const noopRows = pendingRows.filter(
    (r) =>
      normalizeValue(r.fieldKey, r.originalValue) ===
      normalizeValue(r.fieldKey, r.suggestedValue),
  );

  // Also print read-only diagnostics for Reports counts
  const [appliedCount, appliedByField, openIssues, resolvedIssues] =
    await Promise.all([
      db.aiSuggestion.count({ where: { status: "APPLIED" } }),
      db.aiSuggestion.groupBy({
        by: ["fieldKey"],
        where: { status: "APPLIED" },
        _count: { _all: true },
      }),
      db.auditIssue.count({ where: { status: "OPEN" } }),
      db.auditIssue.count({ where: { status: "RESOLVED" } }),
    ]);

  console.log(
    JSON.stringify(
      {
        mode: apply ? "APPLY" : "DRY_RUN",
        totalPending: pendingRows.length,
        noopPendingCount: noopRows.length,
        noopRows: noopRows.map((r) => ({
          id: r.id,
          product: r.product.title,
          fieldKey: r.fieldKey,
          originalValue: (r.originalValue ?? "").slice(0, 80),
          suggestedValue: r.suggestedValue.slice(0, 80),
        })),
        diagnostics: {
          appliedCount,
          openIssues,
          resolvedIssues,
          appliedByField: appliedByField.map((g) => ({
            fieldKey: g.fieldKey,
            count: g._count._all,
          })),
        },
      },
      null,
      2,
    ),
  );

  if (apply && noopRows.length > 0) {
    const res = await db.aiSuggestion.updateMany({
      where: {
        id: { in: noopRows.map((r) => r.id) },
        status: "PENDING",
      },
      data: {
        status: "REJECTED",
        reviewedAt: new Date(),
      },
    });
    console.log(`Updated ${res.count} no-op PENDING row(s) to REJECTED.`);
  }
} finally {
  await db.$disconnect();
}
