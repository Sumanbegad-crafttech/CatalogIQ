import {
  AUDIT_THRESHOLDS,
  RULE_WEIGHTS,
  SIZE_CANONICAL_MAP,
} from "../constants";
import type { AuditProductInput, AuditRule } from "../types";

function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}

function normalizeTagForComparison(tag: string): string {
  return tag
    .toLowerCase()
    .replace(/[-_]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export const titleMissingRule: AuditRule = {
  code: "TITLE_MISSING",
  fieldKey: "title",
  severity: "ERROR",
  weight: RULE_WEIGHTS.TITLE_MISSING,
  category: "common",
  source: "RULE",
  appliesTo: () => true,
  check: (product) => {
    if (!product.title || product.title.trim().length === 0) {
      return {
        passed: false,
        message: "Product title is missing.",
        whyFlagged: "Shoppers and catalog filters require a clear product title.",
        howToFix: "Add a descriptive title including product type and key distinguishing details.",
      };
    }
    return { passed: true };
  },
};

export const titleTooShortRule: AuditRule = {
  code: "TITLE_TOO_SHORT",
  fieldKey: "title",
  severity: "WARNING",
  weight: RULE_WEIGHTS.TITLE_TOO_SHORT,
  category: "common",
  source: "RULE",
  appliesTo: (product) => Boolean(product.title && product.title.trim().length > 0),
  check: (product) => {
    const len = product.title.trim().length;
    if (len < AUDIT_THRESHOLDS.TITLE_MIN_LENGTH) {
      return {
        passed: false,
        message: `Product title is too short (${len} chars; recommended at least ${AUDIT_THRESHOLDS.TITLE_MIN_LENGTH}).`,
        whyFlagged: "Very short titles are often too generic for shoppers to distinguish items.",
        howToFix: "Expand the title with useful facts such as style, material, or fit (if known).",
        details: { length: len, minLength: AUDIT_THRESHOLDS.TITLE_MIN_LENGTH },
      };
    }
    return { passed: true };
  },
};

export const descriptionMissingRule: AuditRule = {
  code: "DESCRIPTION_MISSING",
  fieldKey: "description",
  severity: "ERROR",
  weight: RULE_WEIGHTS.DESCRIPTION_MISSING,
  category: "common",
  source: "RULE",
  appliesTo: () => true,
  check: (product) => {
    if (!product.descriptionText || product.descriptionText.trim().length === 0) {
      return {
        passed: false,
        message: "Product description is missing.",
        whyFlagged: "An empty description leaves shoppers without essential product details.",
        howToFix: "Add a clear description covering materials, fit, construction, and care instructions.",
      };
    }
    return { passed: true };
  },
};

export const descriptionTooShortRule: AuditRule = {
  code: "DESCRIPTION_TOO_SHORT",
  fieldKey: "description",
  severity: "WARNING",
  weight: RULE_WEIGHTS.DESCRIPTION_TOO_SHORT,
  category: "common",
  source: "RULE",
  appliesTo: (product) => Boolean(product.descriptionText && product.descriptionText.trim().length > 0),
  check: (product) => {
    const words = countWords(product.descriptionText);
    if (words < AUDIT_THRESHOLDS.DESCRIPTION_MIN_WORDS) {
      return {
        passed: false,
        message: `Product description is short (${words} words; recommended at least ${AUDIT_THRESHOLDS.DESCRIPTION_MIN_WORDS}).`,
        whyFlagged: "Very brief descriptions often omit facts shoppers need before purchasing.",
        howToFix: "Add helpful factual details like fabric, fit, sizing notes, or use cases.",
        details: { wordCount: words, minWords: AUDIT_THRESHOLDS.DESCRIPTION_MIN_WORDS },
      };
    }
    return { passed: true };
  },
};

export const imageMissingRule: AuditRule = {
  code: "IMAGE_MISSING",
  fieldKey: "images",
  severity: "ERROR",
  weight: RULE_WEIGHTS.IMAGE_MISSING,
  category: "common",
  source: "RULE",
  appliesTo: () => true,
  check: (product) => {
    const hasUsableImage = product.images.some(
      (img) => Boolean(img.url && img.url.trim().length > 0),
    );
    if (!hasUsableImage) {
      return {
        passed: false,
        message: "Product has no usable image.",
        whyFlagged: "Products without images appear incomplete in the storefront and collections.",
        howToFix: "Upload at least one clear product image in Shopify Admin.",
      };
    }
    return { passed: true };
  },
};

export const imageAltMissingRule: AuditRule = {
  code: "IMAGE_ALT_MISSING",
  fieldKey: "imageAltText",
  severity: "WARNING",
  weight: RULE_WEIGHTS.IMAGE_ALT_MISSING,
  category: "common",
  source: "RULE",
  appliesTo: (product) =>
    product.images.some((img) => Boolean(img.url && img.url.trim().length > 0)),
  check: (product) => {
    const usable = product.images.filter(
      (img) => Boolean(img.url && img.url.trim().length > 0),
    );
    const missingAltCount = usable.filter(
      (img) => !img.altText || img.altText.trim().length === 0,
    ).length;

    if (missingAltCount > 0) {
      return {
        passed: false,
        message: `${missingAltCount} product image(s) missing alt text.`,
        whyFlagged: "Alt text supports accessibility and provides context when images cannot load.",
        howToFix: "Add concise, factual alt text describing what is shown in each image.",
        details: { missingAltCount, totalImages: usable.length },
      };
    }
    return { passed: true };
  },
};

export const categoryMissingRule: AuditRule = {
  code: "CATEGORY_MISSING",
  fieldKey: "category",
  severity: "WARNING",
  weight: RULE_WEIGHTS.CATEGORY_MISSING,
  category: "common",
  source: "RULE",
  appliesTo: () => true,
  check: (product) => {
    if (!product.category || product.category.trim().length === 0) {
      return {
        passed: false,
        message: "Product taxonomy category is missing.",
        whyFlagged: "Standardized Shopify categories help keep catalog organization consistent.",
        howToFix: "Select the matching product category in Shopify Admin.",
      };
    }
    return { passed: true };
  },
};

export const productTypeMissingRule: AuditRule = {
  code: "PRODUCT_TYPE_MISSING",
  fieldKey: "productType",
  severity: "WARNING",
  weight: RULE_WEIGHTS.PRODUCT_TYPE_MISSING,
  category: "common",
  source: "RULE",
  appliesTo: () => true,
  check: (product) => {
    if (!product.productType || product.productType.trim().length === 0) {
      return {
        passed: false,
        message: "Product type is missing.",
        whyFlagged: "Product type helps merchants filter products and build automated collections.",
        howToFix: "Set a consistent product type (e.g. T-Shirt, Jeans, Dress, Sneakers).",
      };
    }
    return { passed: true };
  },
};

export const tagsMissingRule: AuditRule = {
  code: "TAGS_MISSING",
  fieldKey: "tags",
  severity: "WARNING",
  weight: RULE_WEIGHTS.TAGS_MISSING,
  category: "common",
  source: "RULE",
  appliesTo: () => true,
  check: (product) => {
    const validTags = product.tags.filter((t) => t.trim().length > 0);
    if (validTags.length === 0) {
      return {
        passed: false,
        message: "Product has no tags.",
        whyFlagged: "Tags help organize products for storefront filtering and internal workflows.",
        howToFix: "Add clean, consistent tags using one naming convention (e.g. lowercase hyphenated).",
      };
    }
    return { passed: true };
  },
};

export const tagsInconsistentRule: AuditRule = {
  code: "TAGS_INCONSISTENT",
  fieldKey: "tags",
  severity: "WARNING",
  weight: RULE_WEIGHTS.TAGS_INCONSISTENT,
  category: "common",
  source: "RULE",
  appliesTo: (product) => product.tags.filter((t) => t.trim().length > 0).length > 0,
  check: (product) => {
    const tags = product.tags.map((t) => t.trim()).filter(Boolean);
    const seen = new Map<string, string[]>();
    const mixedStyles: string[] = [];

    for (const tag of tags) {
      const normalized = normalizeTagForComparison(tag);
      const group = seen.get(normalized) ?? [];
      group.push(tag);
      seen.set(normalized, group);

      // Flag tags containing uppercase letters or underscores/spaces when hyphens are standard
      if (tag !== tag.toLowerCase()) {
        mixedStyles.push(tag);
      }
    }

    const duplicates: string[][] = [];
    for (const group of seen.values()) {
      if (group.length > 1) {
        duplicates.push(group);
      }
    }

    if (duplicates.length > 0) {
      return {
        passed: false,
        message: `Duplicate or near-duplicate tags detected: ${duplicates.map((g) => g.join(" / ")).join(", ")}.`,
        whyFlagged: "Tags that differ only by case, spaces, or hyphens split collection and filter results.",
        howToFix: "Standardize duplicate tags to a single lowercase format (e.g. 'blue-shirt').",
        details: { duplicates },
      };
    }

    if (mixedStyles.length > 0) {
      return {
        passed: false,
        message: `Inconsistent tag capitalization detected: ${mixedStyles.join(", ")}.`,
        whyFlagged: "Mixing uppercase and lowercase tags makes catalog filtering harder to maintain.",
        howToFix: "Normalize tags to consistent lowercase formatting.",
        details: { mixedStyles },
      };
    }

    // Check near-duplicate substring overlap (e.g. "blue-shirt" and "blue")
    const hasHyphen = tags.some((t) => t.includes("-"));
    const hasSpace = tags.some((t) => t.includes(" "));
    if (hasHyphen && hasSpace) {
      return {
        passed: false,
        message: "Tags mix hyphenated and space-separated formats.",
        whyFlagged: "Using multiple tag separators creates inconsistent naming conventions.",
        howToFix: "Pick one separator style (recommended: lowercase-hyphenated) across all tags.",
      };
    }

    return { passed: true };
  },
};

export const seoTitleMissingRule: AuditRule = {
  code: "SEO_TITLE_MISSING",
  fieldKey: "seoTitle",
  severity: "WARNING",
  weight: RULE_WEIGHTS.SEO_TITLE_MISSING,
  category: "common",
  source: "RULE",
  appliesTo: () => true,
  check: (product) => {
    if (!product.seoTitle || product.seoTitle.trim().length === 0) {
      return {
        passed: false,
        message: "SEO title is missing.",
        whyFlagged: "A custom SEO title lets merchants control how the product page title appears.",
        howToFix: "Add a concise SEO title summarizing the product (up to 60 characters).",
      };
    }
    return { passed: true };
  },
};

export const seoDescriptionMissingRule: AuditRule = {
  code: "SEO_DESCRIPTION_MISSING",
  fieldKey: "seoDescription",
  severity: "WARNING",
  weight: RULE_WEIGHTS.SEO_DESCRIPTION_MISSING,
  category: "common",
  source: "RULE",
  appliesTo: () => true,
  check: (product) => {
    if (!product.seoDescription || product.seoDescription.trim().length === 0) {
      return {
        passed: false,
        message: "SEO meta description is missing.",
        whyFlagged: "A missing meta description leaves the product summary blank in search metadata.",
        howToFix: "Write a clear, factual meta description (up to 160 characters).",
      };
    }
    return { passed: true };
  },
};

export const seoLengthWarningRule: AuditRule = {
  code: "SEO_LENGTH_WARNING",
  fieldKey: "seo",
  severity: "SUGGESTION",
  weight: RULE_WEIGHTS.SEO_LENGTH_WARNING,
  category: "common",
  source: "RULE",
  appliesTo: (product) =>
    Boolean(product.seoTitle?.trim() || product.seoDescription?.trim()),
  check: (product) => {
    const titleLen = product.seoTitle?.trim().length ?? 0;
    const descLen = product.seoDescription?.trim().length ?? 0;
    const issues: string[] = [];

    if (titleLen > AUDIT_THRESHOLDS.SEO_TITLE_MAX_LENGTH) {
      issues.push(
        `SEO title is ${titleLen} chars (recommended ≤ ${AUDIT_THRESHOLDS.SEO_TITLE_MAX_LENGTH})`,
      );
    }
    if (descLen > AUDIT_THRESHOLDS.SEO_DESCRIPTION_MAX_LENGTH) {
      issues.push(
        `SEO description is ${descLen} chars (recommended ≤ ${AUDIT_THRESHOLDS.SEO_DESCRIPTION_MAX_LENGTH})`,
      );
    }

    if (issues.length > 0) {
      return {
        passed: false,
        message: `${issues.join("; ")}.`,
        whyFlagged: "Overly long SEO fields may be truncated when displayed.",
        howToFix: "Shorten the SEO title and/or meta description to fit within recommended character limits.",
        details: { titleLen, descLen },
      };
    }
    return { passed: true };
  },
};

export const variantOptionValueEmptyRule: AuditRule = {
  code: "VARIANT_OPTION_VALUE_EMPTY",
  fieldKey: "variants",
  severity: "ERROR",
  weight: RULE_WEIGHTS.VARIANT_OPTION_VALUE_EMPTY,
  category: "common",
  source: "RULE",
  appliesTo: (product: AuditProductInput) => product.variants.length > 0,
  check: (product) => {
    const emptyEntries: string[] = [];
    for (const variant of product.variants) {
      for (const opt of variant.selectedOptions) {
        if (!opt.value || opt.value.trim().length === 0) {
          emptyEntries.push(opt.name || "Option");
        }
      }
    }

    if (emptyEntries.length > 0) {
      return {
        passed: false,
        message: `Variant has empty option value for: ${Array.from(new Set(emptyEntries)).join(", ")}.`,
        whyFlagged: "Empty variant option values break size/color selectors and catalog filtering.",
        howToFix: "Fill in the missing option value for every variant in Shopify Admin.",
        details: { emptyEntries },
      };
    }
    return { passed: true };
  },
};

export const variantOptionsInconsistentRule: AuditRule = {
  code: "VARIANT_OPTIONS_INCONSISTENT",
  fieldKey: "variants",
  severity: "WARNING",
  weight: RULE_WEIGHTS.VARIANT_OPTIONS_INCONSISTENT,
  category: "common",
  source: "RULE",
  appliesTo: (product: AuditProductInput) => product.variants.length > 1,
  check: (product) => {
    const byOptionName = new Map<string, Map<string, Set<string>>>();

    for (const variant of product.variants) {
      for (const opt of variant.selectedOptions) {
        const rawName = opt.name.trim().toLowerCase();
        const rawValue = opt.value.trim();
        if (!rawName || !rawValue) continue;

        let canonicalVal = rawValue.toLowerCase();
        if (rawName === "size" && SIZE_CANONICAL_MAP[canonicalVal]) {
          canonicalVal = SIZE_CANONICAL_MAP[canonicalVal];
        }

        const valueMap = byOptionName.get(rawName) ?? new Map<string, Set<string>>();
        const variantsSeen = valueMap.get(canonicalVal) ?? new Set<string>();
        variantsSeen.add(rawValue);
        valueMap.set(canonicalVal, variantsSeen);
        byOptionName.set(rawName, valueMap);
      }
    }

    const conflicts: string[] = [];
    for (const [optName, valueMap] of byOptionName.entries()) {
      for (const [, rawForms] of valueMap.entries()) {
        if (rawForms.size > 1) {
          conflicts.push(`${optName}: ${Array.from(rawForms).join(" vs ")}`);
        }
      }
    }

    if (conflicts.length > 0) {
      return {
        passed: false,
        message: `Inconsistent variant option values detected (${conflicts.join("; ")}).`,
        whyFlagged: "Different spellings or casing for the same option value cause duplicate filter choices.",
        howToFix: "Standardize option values across variants (e.g. always use 'M' or always 'Medium', and consistent casing).",
        details: { conflicts },
      };
    }
    return { passed: true };
  },
};

export const commonRules: AuditRule[] = [
  titleMissingRule,
  titleTooShortRule,
  descriptionMissingRule,
  descriptionTooShortRule,
  imageMissingRule,
  imageAltMissingRule,
  categoryMissingRule,
  productTypeMissingRule,
  tagsMissingRule,
  tagsInconsistentRule,
  seoTitleMissingRule,
  seoDescriptionMissingRule,
  seoLengthWarningRule,
  variantOptionValueEmptyRule,
  variantOptionsInconsistentRule,
];
