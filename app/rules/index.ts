import { apparelRules } from "./apparel";
import { commonRules } from "./common";
import type {
  AuditProductInput,
  AuditRule,
  EvaluatedIssue,
  ProductAuditEvaluation,
} from "./types";

export const ALL_AUDIT_RULES: AuditRule[] = [...commonRules, ...apparelRules];

/**
 * Evaluates all applicable pure deterministic rules against a single product.
 * Zero DB or network calls. Same input always returns identical output.
 */
export function evaluateProductRules(
  product: AuditProductInput,
  rules: AuditRule[] = ALL_AUDIT_RULES,
): ProductAuditEvaluation {
  let applicableRules = 0;
  let passedRules = 0;
  let totalApplicableWeight = 0;
  let passedWeight = 0;
  const issues: EvaluatedIssue[] = [];

  for (const rule of rules) {
    if (!rule.appliesTo(product)) {
      continue;
    }

    applicableRules += 1;
    totalApplicableWeight += rule.weight;

    const result = rule.check(product);
    if (result.passed) {
      passedRules += 1;
      passedWeight += rule.weight;
    } else {
      issues.push({
        ruleCode: rule.code,
        fieldKey: rule.fieldKey,
        severity: rule.severity,
        weight: rule.weight,
        message: result.message,
        whyFlagged: result.whyFlagged,
        howToFix: result.howToFix,
        source: rule.source,
      });
    }
  }

  return {
    applicableRules,
    passedRules,
    totalApplicableWeight,
    passedWeight,
    issues,
  };
}

export * from "./types";
export * from "./constants";
export { commonRules } from "./common";
export { apparelRules } from "./apparel";
