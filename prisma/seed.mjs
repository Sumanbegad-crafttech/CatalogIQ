import { PrismaClient, IssueType } from "@prisma/client";

const prisma = new PrismaClient();

const DEFAULT_RULES = [
  // Common rules
  { id: "sys_title_missing", category: "common", fieldKey: "title", ruleCode: "TITLE_MISSING", severity: IssueType.ERROR, weight: 3 },
  { id: "sys_title_too_short", category: "common", fieldKey: "title", ruleCode: "TITLE_TOO_SHORT", severity: IssueType.WARNING, weight: 1.5, ruleConfig: { minLength: 10 } },
  { id: "sys_description_missing", category: "common", fieldKey: "description", ruleCode: "DESCRIPTION_MISSING", severity: IssueType.ERROR, weight: 3 },
  { id: "sys_description_too_short", category: "common", fieldKey: "description", ruleCode: "DESCRIPTION_TOO_SHORT", severity: IssueType.WARNING, weight: 1.5, ruleConfig: { minWords: 20 } },
  { id: "sys_image_missing", category: "common", fieldKey: "images", ruleCode: "IMAGE_MISSING", severity: IssueType.ERROR, weight: 3 },
  { id: "sys_image_alt_missing", category: "common", fieldKey: "imageAltText", ruleCode: "IMAGE_ALT_MISSING", severity: IssueType.WARNING, weight: 1 },
  { id: "sys_category_missing", category: "common", fieldKey: "category", ruleCode: "CATEGORY_MISSING", severity: IssueType.WARNING, weight: 1.5 },
  { id: "sys_product_type_missing", category: "common", fieldKey: "productType", ruleCode: "PRODUCT_TYPE_MISSING", severity: IssueType.WARNING, weight: 1 },
  { id: "sys_tags_missing", category: "common", fieldKey: "tags", ruleCode: "TAGS_MISSING", severity: IssueType.WARNING, weight: 1 },
  { id: "sys_tags_inconsistent", category: "common", fieldKey: "tags", ruleCode: "TAGS_INCONSISTENT", severity: IssueType.WARNING, weight: 1 },
  { id: "sys_seo_title_missing", category: "common", fieldKey: "seoTitle", ruleCode: "SEO_TITLE_MISSING", severity: IssueType.WARNING, weight: 1.5 },
  { id: "sys_seo_description_missing", category: "common", fieldKey: "seoDescription", ruleCode: "SEO_DESCRIPTION_MISSING", severity: IssueType.WARNING, weight: 1.5 },
  { id: "sys_seo_length_warning", category: "common", fieldKey: "seo", ruleCode: "SEO_LENGTH_WARNING", severity: IssueType.SUGGESTION, weight: 0.5, ruleConfig: { titleMax: 60, descriptionMax: 160 } },
  // Variant rules
  { id: "sys_variant_options_inconsistent", category: "common", fieldKey: "variants", ruleCode: "VARIANT_OPTIONS_INCONSISTENT", severity: IssueType.WARNING, weight: 2 },
  { id: "sys_variant_option_value_empty", category: "common", fieldKey: "variants", ruleCode: "VARIANT_OPTION_VALUE_EMPTY", severity: IssueType.ERROR, weight: 2 },
  // Apparel rules
  { id: "sys_apparel_size_missing", category: "apparel", fieldKey: "size", ruleCode: "SIZE_MISSING", severity: IssueType.WARNING, weight: 1.5 },
  { id: "sys_apparel_color_missing", category: "apparel", fieldKey: "color", ruleCode: "COLOR_MISSING", severity: IssueType.WARNING, weight: 1.5 },
  { id: "sys_apparel_material_missing", category: "apparel", fieldKey: "material", ruleCode: "MATERIAL_MISSING", severity: IssueType.WARNING, weight: 1.5 },
  { id: "sys_apparel_fit_missing", category: "apparel", fieldKey: "fit", ruleCode: "FIT_MISSING", severity: IssueType.WARNING, weight: 1 },
  { id: "sys_apparel_pattern_missing", category: "apparel", fieldKey: "pattern", ruleCode: "PATTERN_MISSING", severity: IssueType.SUGGESTION, weight: 0.5 },
];

async function main() {
  for (const rule of DEFAULT_RULES) {
    await prisma.attributeRule.upsert({
      where: { id: rule.id },
      update: {
        category: rule.category,
        fieldKey: rule.fieldKey,
        ruleCode: rule.ruleCode,
        severity: rule.severity,
        weight: rule.weight,
        ruleConfig: rule.ruleConfig ?? undefined,
        isEnabled: true,
      },
      create: {
        id: rule.id,
        shopId: null,
        category: rule.category,
        fieldKey: rule.fieldKey,
        ruleCode: rule.ruleCode,
        severity: rule.severity,
        weight: rule.weight,
        ruleConfig: rule.ruleConfig ?? undefined,
        isEnabled: true,
      },
    });
  }

  console.log(`Seeded ${DEFAULT_RULES.length} system default attribute rules.`);
}

main()
  .catch((error) => {
    console.error("Failed to seed attribute rules:", error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
