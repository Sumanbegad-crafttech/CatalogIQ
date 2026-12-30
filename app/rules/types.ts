export type RuleSeverity = "ERROR" | "WARNING" | "SUGGESTION";
export type RuleCategory = "common" | "apparel";

export interface AuditVariantInput {
  title: string | null;
  sku: string | null;
  barcode: string | null;
  price: string | null;
  selectedOptions: Array<{ name: string; value: string }>;
}

export interface AuditImageInput {
  url: string | null;
  altText: string | null;
  position: number;
}

export interface AuditMetafieldInput {
  namespace: string;
  key: string;
  value: string;
  type: string;
}

export interface AuditProductInput {
  id: string;
  shopifyProductId: string;
  title: string;
  descriptionText: string;
  descriptionHtml: string | null;
  productType: string | null;
  category: string | null;
  vendor: string | null;
  status: string;
  tags: string[];
  seoTitle: string | null;
  seoDescription: string | null;
  variants: AuditVariantInput[];
  images: AuditImageInput[];
  metafields: AuditMetafieldInput[];
}

export interface RuleCheckFail {
  passed: false;
  message: string;
  whyFlagged: string;
  howToFix: string;
  details?: Record<string, unknown>;
}

export interface RuleCheckPass {
  passed: true;
}

export type RuleCheckResult = RuleCheckPass | RuleCheckFail;

export interface AuditRule {
  readonly code: string;
  readonly fieldKey: string;
  readonly severity: RuleSeverity;
  readonly weight: number;
  readonly category: RuleCategory;
  readonly source: "RULE";
  appliesTo(product: AuditProductInput): boolean;
  check(product: AuditProductInput): RuleCheckResult;
}

export interface EvaluatedIssue {
  ruleCode: string;
  fieldKey: string;
  severity: RuleSeverity;
  weight: number;
  message: string;
  whyFlagged: string;
  howToFix: string;
  source: "RULE";
}

export interface ProductAuditEvaluation {
  applicableRules: number;
  passedRules: number;
  totalApplicableWeight: number;
  passedWeight: number;
  issues: EvaluatedIssue[];
}
