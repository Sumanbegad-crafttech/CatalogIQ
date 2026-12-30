import type { ProductAuditEvaluation } from "../rules";

export function roundToOneDecimal(value: number): number {
  return Math.round(value * 10) / 10;
}

/**
 * Calculates a product's health score (0–100) from rule evaluation weights:
 *   score = (passedWeight / totalApplicableWeight) * 100
 *
 * Returns 100 when a product has 0 applicable rules.
 * See docs/SCORING.md for the documented formula and weights.
 */
export function calculateProductScore(
  evaluation: Pick<
    ProductAuditEvaluation,
    "passedWeight" | "totalApplicableWeight"
  >,
): number {
  if (evaluation.totalApplicableWeight <= 0) {
    return 100;
  }
  const raw = (evaluation.passedWeight / evaluation.totalApplicableWeight) * 100;
  return roundToOneDecimal(Math.max(0, Math.min(100, raw)));
}

/**
 * Calculates the catalog health score as the arithmetic mean of product scores.
 * Returns null if no products were scored.
 */
export function calculateCatalogScore(productScores: number[]): number | null {
  if (productScores.length === 0) {
    return null;
  }
  const sum = productScores.reduce((acc, s) => acc + s, 0);
  return roundToOneDecimal(sum / productScores.length);
}
