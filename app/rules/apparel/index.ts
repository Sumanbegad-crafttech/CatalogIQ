import {
  APPAREL_CATEGORY_KEYWORDS,
  COLOR_KEYWORDS,
  FIT_KEYWORDS,
  GARMENT_KEYWORDS,
  MATERIAL_KEYWORDS,
  PATTERN_KEYWORDS,
  RULE_WEIGHTS,
} from "../constants";
import type { AuditProductInput, AuditRule } from "../types";

export function isApparelProduct(product: AuditProductInput): boolean {
  const haystack = `${product.category ?? ""} ${product.productType ?? ""} ${product.title}`
    .toLowerCase()
    .trim();
  if (!haystack) return false;
  return APPAREL_CATEGORY_KEYWORDS.some((kw) => haystack.includes(kw));
}

export function isGarmentProduct(product: AuditProductInput): boolean {
  const typeOrCat = `${product.category ?? ""} ${product.productType ?? ""}`
    .toLowerCase()
    .trim();
  // Exclude pure footwear/accessories from fit/pattern requirements
  if (
    /shoe|sneaker|boot|loafer|footwear|belt|scarf|hat|beanie|cap|sock|bag|handbag/.test(
      typeOrCat,
    )
  ) {
    return false;
  }
  const haystack = `${typeOrCat} ${product.title}`.toLowerCase();
  return GARMENT_KEYWORDS.some((kw) => haystack.includes(kw));
}

function getCombinedText(product: AuditProductInput): string {
  const metafieldText = product.metafields.map((m) => `${m.key} ${m.value}`).join(" ");
  const variantText = product.variants
    .flatMap((v) => v.selectedOptions.map((o) => `${o.name} ${o.value}`))
    .join(" ");
  return `${product.title} ${product.descriptionText} ${product.tags.join(" ")} ${metafieldText} ${variantText}`.toLowerCase();
}

function hasOptionOrMetafield(
  product: AuditProductInput,
  optionNames: string[],
  metafieldKeys: string[],
): boolean {
  const hasVariantOpt = product.variants.some((v) =>
    v.selectedOptions.some(
      (o) =>
        optionNames.includes(o.name.trim().toLowerCase()) &&
        o.value.trim().length > 0,
    ),
  );
  if (hasVariantOpt) return true;

  return product.metafields.some(
    (m) =>
      metafieldKeys.includes(m.key.trim().toLowerCase()) &&
      m.value.trim().length > 0,
  );
}

function hasAnyKeyword(text: string, keywords: string[]): boolean {
  return keywords.some((kw) => text.includes(kw));
}

export const sizeMissingRule: AuditRule = {
  code: "SIZE_MISSING",
  fieldKey: "size",
  severity: "WARNING",
  weight: RULE_WEIGHTS.SIZE_MISSING,
  category: "apparel",
  source: "RULE",
  appliesTo: isApparelProduct,
  check: (product) => {
    if (
      hasOptionOrMetafield(product, ["size", "sizing"], ["size"])
    ) {
      return { passed: true };
    }
    return {
      passed: false,
      message: "Size attribute is missing.",
      whyFlagged: "Fashion and footwear shoppers rely on size information to choose the right variant.",
      howToFix: "Add a non-empty 'Size' variant option or size metafield.",
    };
  },
};

export const colorMissingRule: AuditRule = {
  code: "COLOR_MISSING",
  fieldKey: "color",
  severity: "WARNING",
  weight: RULE_WEIGHTS.COLOR_MISSING,
  category: "apparel",
  source: "RULE",
  appliesTo: isApparelProduct,
  check: (product) => {
    if (
      hasOptionOrMetafield(product, ["color", "colour"], ["color", "colour"]) ||
      hasAnyKeyword(getCombinedText(product), COLOR_KEYWORDS)
    ) {
      return { passed: true };
    }
    return {
      passed: false,
      message: "Color attribute is missing.",
      whyFlagged: "Color helps shoppers identify and filter apparel items.",
      howToFix: "Add a 'Color' variant option, metafield, or specify the color in the product data.",
    };
  },
};

export const materialMissingRule: AuditRule = {
  code: "MATERIAL_MISSING",
  fieldKey: "material",
  severity: "WARNING",
  weight: RULE_WEIGHTS.MATERIAL_MISSING,
  category: "apparel",
  source: "RULE",
  appliesTo: isApparelProduct,
  check: (product) => {
    if (
      hasOptionOrMetafield(product, ["material", "fabric"], ["material", "fabric"]) ||
      hasAnyKeyword(getCombinedText(product), MATERIAL_KEYWORDS)
    ) {
      return { passed: true };
    }
    return {
      passed: false,
      message: "Material or fabric information is missing.",
      whyFlagged: "Shoppers frequently check fabric composition before buying apparel or footwear.",
      howToFix: "Specify the verified material/fabric in the description, tags, or metafields (do not guess unknown materials).",
    };
  },
};

export const fitMissingRule: AuditRule = {
  code: "FIT_MISSING",
  fieldKey: "fit",
  severity: "WARNING",
  weight: RULE_WEIGHTS.FIT_MISSING,
  category: "apparel",
  source: "RULE",
  appliesTo: isGarmentProduct,
  check: (product) => {
    if (
      hasOptionOrMetafield(product, ["fit"], ["fit"]) ||
      hasAnyKeyword(getCombinedText(product), FIT_KEYWORDS)
    ) {
      return { passed: true };
    }
    return {
      passed: false,
      message: "Fit attribute is missing.",
      whyFlagged: "Garment fit (e.g. regular fit, slim fit, relaxed fit) helps shoppers understand sizing.",
      howToFix: "Add the verified garment fit to the description, tags, or a fit metafield.",
    };
  },
};

export const patternMissingRule: AuditRule = {
  code: "PATTERN_MISSING",
  fieldKey: "pattern",
  severity: "SUGGESTION",
  weight: RULE_WEIGHTS.PATTERN_MISSING,
  category: "apparel",
  source: "RULE",
  appliesTo: isGarmentProduct,
  check: (product) => {
    if (
      hasOptionOrMetafield(product, ["pattern"], ["pattern"]) ||
      hasAnyKeyword(getCombinedText(product), PATTERN_KEYWORDS)
    ) {
      return { passed: true };
    }
    return {
      passed: false,
      message: "Pattern attribute is not specified.",
      whyFlagged: "Pattern (e.g. solid, striped, floral) is optional but improves catalog filtering.",
      howToFix: "Add a pattern tag, metafield, or note in the description if relevant.",
    };
  },
};

export const apparelRules: AuditRule[] = [
  sizeMissingRule,
  colorMissingRule,
  materialMissingRule,
  fitMissingRule,
  patternMissingRule,
];
