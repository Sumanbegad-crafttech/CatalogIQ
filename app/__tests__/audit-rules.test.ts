import { describe, expect, it } from "vitest";
import {
  ALL_AUDIT_RULES,
  evaluateProductRules,
  type AuditProductInput,
} from "../rules";
import {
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
} from "../rules/common";
import {
  sizeMissingRule,
  colorMissingRule,
  materialMissingRule,
  fitMissingRule,
  patternMissingRule,
} from "../rules/apparel";
import {
  calculateCatalogScore,
  calculateProductScore,
} from "../services/scoring.server";

function makeCompleteProduct(
  overrides: Partial<AuditProductInput> = {},
): AuditProductInput {
  return {
    id: "prod-1",
    shopifyProductId: "gid://shopify/Product/1",
    title: "Classic Organic Cotton Crew Neck Tee",
    descriptionText:
      "Soft breathable everyday crew neck t-shirt crafted from 100% organic combed cotton with a relaxed regular fit and reinforced shoulder seams. Machine washable for easy care.",
    descriptionHtml: "<p>Soft breathable everyday crew neck t-shirt.</p>",
    productType: "T-Shirt",
    category: "Apparel & Accessories > Clothing > Shirts & Tops",
    vendor: "Northline Apparel",
    status: "ACTIVE",
    tags: ["t-shirt", "cotton", "crew-neck", "regular-fit", "solid"],
    seoTitle: "Classic Cotton Crew Neck Tee | Northline",
    seoDescription:
      "Shop our soft 100% organic cotton crew neck t-shirt in a relaxed regular fit for everyday comfort.",
    variants: [
      {
        title: "S / Navy",
        sku: "TEE-S-NVY",
        barcode: null,
        price: "29.00",
        selectedOptions: [
          { name: "Size", value: "S" },
          { name: "Color", value: "Navy" },
        ],
      },
      {
        title: "M / Navy",
        sku: "TEE-M-NVY",
        barcode: null,
        price: "29.00",
        selectedOptions: [
          { name: "Size", value: "M" },
          { name: "Color", value: "Navy" },
        ],
      },
    ],
    images: [
      {
        url: "https://placehold.co/800x1000",
        altText: "Classic organic cotton crew neck t-shirt in navy",
        position: 0,
      },
    ],
    metafields: [],
    ...overrides,
  };
}

describe("Common & variant deterministic rules", () => {
  it("TITLE_MISSING passes and fails correctly", () => {
    expect(titleMissingRule.check(makeCompleteProduct()).passed).toBe(true);
    expect(titleMissingRule.check(makeCompleteProduct({ title: "   " })).passed).toBe(false);
  });

  it("TITLE_TOO_SHORT handles pass, fail, and not-applicable", () => {
    expect(titleTooShortRule.appliesTo(makeCompleteProduct({ title: "" }))).toBe(false);
    expect(titleTooShortRule.check(makeCompleteProduct()).passed).toBe(true);
    expect(titleTooShortRule.check(makeCompleteProduct({ title: "Tee" })).passed).toBe(false);
  });

  it("DESCRIPTION_MISSING passes and fails correctly", () => {
    expect(descriptionMissingRule.check(makeCompleteProduct()).passed).toBe(true);
    expect(descriptionMissingRule.check(makeCompleteProduct({ descriptionText: "" })).passed).toBe(false);
  });

  it("DESCRIPTION_TOO_SHORT handles pass, fail, and not-applicable", () => {
    expect(descriptionTooShortRule.appliesTo(makeCompleteProduct({ descriptionText: "" }))).toBe(false);
    expect(descriptionTooShortRule.check(makeCompleteProduct()).passed).toBe(true);
    expect(descriptionTooShortRule.check(makeCompleteProduct({ descriptionText: "Easy summer shorts." })).passed).toBe(false);
  });

  it("IMAGE_MISSING passes and fails correctly", () => {
    expect(imageMissingRule.check(makeCompleteProduct()).passed).toBe(true);
    expect(imageMissingRule.check(makeCompleteProduct({ images: [] })).passed).toBe(false);
  });

  it("IMAGE_ALT_MISSING handles pass, fail, and not-applicable", () => {
    expect(imageAltMissingRule.appliesTo(makeCompleteProduct({ images: [] }))).toBe(false);
    expect(imageAltMissingRule.check(makeCompleteProduct()).passed).toBe(true);
    expect(
      imageAltMissingRule.check(
        makeCompleteProduct({
          images: [{ url: "https://placehold.co/100", altText: "", position: 0 }],
        }),
      ).passed,
    ).toBe(false);
  });

  it("CATEGORY_MISSING and PRODUCT_TYPE_MISSING work", () => {
    expect(categoryMissingRule.check(makeCompleteProduct()).passed).toBe(true);
    expect(categoryMissingRule.check(makeCompleteProduct({ category: null })).passed).toBe(false);
    expect(productTypeMissingRule.check(makeCompleteProduct()).passed).toBe(true);
    expect(productTypeMissingRule.check(makeCompleteProduct({ productType: "" })).passed).toBe(false);
  });

  it("TAGS_MISSING and TAGS_INCONSISTENT work", () => {
    expect(tagsMissingRule.check(makeCompleteProduct()).passed).toBe(true);
    expect(tagsMissingRule.check(makeCompleteProduct({ tags: [] })).passed).toBe(false);

    expect(tagsInconsistentRule.appliesTo(makeCompleteProduct({ tags: [] }))).toBe(false);
    expect(tagsInconsistentRule.check(makeCompleteProduct()).passed).toBe(true);
    expect(
      tagsInconsistentRule.check(
        makeCompleteProduct({ tags: ["Blue-Shirt", "blue shirt", "BLUE"] }),
      ).passed,
    ).toBe(false);
    expect(
      tagsInconsistentRule.check(
        makeCompleteProduct({ tags: ["casual-wear", "summer top"] }),
      ).passed,
    ).toBe(false);
  });

  it("SEO_TITLE_MISSING, SEO_DESCRIPTION_MISSING, and SEO_LENGTH_WARNING work", () => {
    expect(seoTitleMissingRule.check(makeCompleteProduct()).passed).toBe(true);
    expect(seoTitleMissingRule.check(makeCompleteProduct({ seoTitle: null })).passed).toBe(false);
    expect(seoDescriptionMissingRule.check(makeCompleteProduct()).passed).toBe(true);
    expect(seoDescriptionMissingRule.check(makeCompleteProduct({ seoDescription: "" })).passed).toBe(false);

    expect(
      seoLengthWarningRule.appliesTo(
        makeCompleteProduct({ seoTitle: null, seoDescription: null }),
      ),
    ).toBe(false);
    expect(seoLengthWarningRule.check(makeCompleteProduct()).passed).toBe(true);
    expect(
      seoLengthWarningRule.check(
        makeCompleteProduct({ seoTitle: "A".repeat(75) }),
      ).passed,
    ).toBe(false);
  });

  it("VARIANT_OPTION_VALUE_EMPTY and VARIANT_OPTIONS_INCONSISTENT work", () => {
    expect(variantOptionValueEmptyRule.appliesTo(makeCompleteProduct({ variants: [] }))).toBe(false);
    expect(variantOptionValueEmptyRule.check(makeCompleteProduct()).passed).toBe(true);
    expect(
      variantOptionValueEmptyRule.check(
        makeCompleteProduct({
          variants: [
            {
              title: "Blank",
              sku: null,
              barcode: null,
              price: "10.00",
              selectedOptions: [{ name: "Size", value: " " }],
            },
          ],
        }),
      ).passed,
    ).toBe(false);

    expect(variantOptionsInconsistentRule.appliesTo(makeCompleteProduct({ variants: [makeCompleteProduct().variants[0]] }))).toBe(false);
    expect(variantOptionsInconsistentRule.check(makeCompleteProduct()).passed).toBe(true);
    expect(
      variantOptionsInconsistentRule.check(
        makeCompleteProduct({
          variants: [
            {
              title: "M / Black",
              sku: "1",
              barcode: null,
              price: "50",
              selectedOptions: [
                { name: "Size", value: "M" },
                { name: "Color", value: "Black" },
              ],
            },
            {
              title: "Medium / black",
              sku: "2",
              barcode: null,
              price: "50",
              selectedOptions: [
                { name: "Size", value: "Medium" },
                { name: "Color", value: "black" },
              ],
            },
          ],
        }),
      ).passed,
    ).toBe(false);
  });
});

describe("Apparel deterministic rules", () => {
  const nonApparel = makeCompleteProduct({
    title: "Ceramic Pour Over Coffee Dripper",
    category: "Home & Garden > Kitchen & Dining",
    productType: "Kitchenware",
    descriptionText: "Minimal ceramic coffee dripper for daily brewing routines at home.",
    tags: ["coffee", "ceramic"],
    variants: [],
  });

  const sneakers = makeCompleteProduct({
    title: "Minimal Low-Top Leather Sneakers",
    category: "Apparel & Accessories > Shoes > Sneakers",
    productType: "Sneakers",
    descriptionText: "Clean low-top everyday sneakers made with full-grain leather uppers and rubber soles for comfort.",
    tags: ["sneakers", "leather", "footwear"],
    variants: [
      {
        title: "8 / White",
        sku: "SNK-8",
        barcode: null,
        price: "118.00",
        selectedOptions: [
          { name: "Size", value: "8" },
          { name: "Color", value: "White" },
        ],
      },
    ],
  });

  it("skips apparel rules for non-apparel products", () => {
    expect(sizeMissingRule.appliesTo(nonApparel)).toBe(false);
    expect(colorMissingRule.appliesTo(nonApparel)).toBe(false);
    expect(materialMissingRule.appliesTo(nonApparel)).toBe(false);
    expect(fitMissingRule.appliesTo(nonApparel)).toBe(false);
    expect(patternMissingRule.appliesTo(nonApparel)).toBe(false);
  });

  it("skips fit and pattern rules for footwear", () => {
    expect(sizeMissingRule.appliesTo(sneakers)).toBe(true);
    expect(fitMissingRule.appliesTo(sneakers)).toBe(false);
    expect(patternMissingRule.appliesTo(sneakers)).toBe(false);
  });

  it("checks SIZE, COLOR, MATERIAL, FIT, and PATTERN accurately", () => {
    const complete = makeCompleteProduct();
    expect(sizeMissingRule.check(complete).passed).toBe(true);
    expect(colorMissingRule.check(complete).passed).toBe(true);
    expect(materialMissingRule.check(complete).passed).toBe(true);
    expect(fitMissingRule.check(complete).passed).toBe(true);
    expect(patternMissingRule.check(complete).passed).toBe(true);

    const incompleteGarment = makeCompleteProduct({
      title: "Classic Basic Top",
      descriptionText: "Simple everyday garment with short sleeves and clean seams suitable for layering or casual wear.",
      tags: ["basic", "top"],
      variants: [],
      metafields: [],
    });

    expect(sizeMissingRule.check(incompleteGarment).passed).toBe(false);
    expect(colorMissingRule.check(incompleteGarment).passed).toBe(false);
    expect(materialMissingRule.check(incompleteGarment).passed).toBe(false);
    expect(fitMissingRule.check(incompleteGarment).passed).toBe(false);
    expect(patternMissingRule.check(incompleteGarment).passed).toBe(false);
  });
});

describe("Scoring calculations & fixture verification", () => {
  it("calculates product score accurately from hand-computed weights", () => {
    // 6.0 passed / 10.5 total = 57.1428... -> 57.1
    expect(
      calculateProductScore({ passedWeight: 6.0, totalApplicableWeight: 10.5 }),
    ).toBe(57.1);
    expect(
      calculateProductScore({ passedWeight: 0, totalApplicableWeight: 0 }),
    ).toBe(100);
  });

  it("calculates catalog score accurately as arithmetic mean", () => {
    expect(calculateCatalogScore([100, 50, 75])).toBe(75);
    expect(calculateCatalogScore([90.5, 80.2, 60.0])).toBe(76.9);
    expect(calculateCatalogScore([])).toBeNull();
  });

  it("produces zero ERROR issues on a complete fashion product and is repeatable", () => {
    const product = makeCompleteProduct();
    const run1 = evaluateProductRules(product, ALL_AUDIT_RULES);
    const run2 = evaluateProductRules(product, ALL_AUDIT_RULES);

    expect(run1).toEqual(run2);
    expect(run1.issues.filter((i) => i.severity === "ERROR")).toHaveLength(0);
    expect(calculateProductScore(run1)).toBe(100);
  });

  it("matches expected issue codes from docs/test-products-expected-issues.md", () => {
    const fixtures: Array<{ product: AuditProductInput; expected: string[] }> = [
      {
        product: makeCompleteProduct({
          title: "Tee",
          seoTitle: null,
          seoDescription: null,
        }),
        expected: ["TITLE_TOO_SHORT", "SEO_TITLE_MISSING", "SEO_DESCRIPTION_MISSING"],
      },
      {
        product: makeCompleteProduct({
          descriptionText: "",
          images: [],
          seoTitle: null,
          seoDescription: null,
        }),
        expected: [
          "DESCRIPTION_MISSING",
          "IMAGE_MISSING",
          "SEO_TITLE_MISSING",
          "SEO_DESCRIPTION_MISSING",
        ],
      },
      {
        product: makeCompleteProduct({
          tags: ["Blue-Shirt", "blue shirt", "BLUE"],
          images: [{ url: "https://placehold.co/800x1000", altText: "", position: 0 }],
        }),
        expected: ["TAGS_INCONSISTENT", "IMAGE_ALT_MISSING"],
      },
      {
        product: makeCompleteProduct({
          variants: [
            {
              title: "M / Black",
              sku: "1",
              barcode: null,
              price: "62.00",
              selectedOptions: [
                { name: "Size", value: "M" },
                { name: "Color", value: "Black" },
              ],
            },
            {
              title: "Medium / black",
              sku: "2",
              barcode: null,
              price: "62.00",
              selectedOptions: [
                { name: "Size", value: "Medium" },
                { name: "Color", value: "black" },
              ],
            },
          ],
        }),
        expected: ["VARIANT_OPTIONS_INCONSISTENT"],
      },
    ];

    for (const { product, expected } of fixtures) {
      const codes = evaluateProductRules(product, ALL_AUDIT_RULES).issues.map(
        (i) => i.ruleCode,
      );
      for (const expectedCode of expected) {
        expect(codes).toContain(expectedCode);
      }
    }
  });
});
