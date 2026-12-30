import { z } from "zod";

export const EvidenceSourceSchema = z.enum([
  "title",
  "description",
  "variant_option",
  "tag",
  "metafield",
  "merchant_input",
]);

export type EvidenceSource = z.infer<typeof EvidenceSourceSchema>;

export const AttributeWithEvidenceSchema = z
  .object({
    value: z.string().trim().min(1).max(120).nullable(),
    evidence: EvidenceSourceSchema.nullable(),
  })
  .strict()
  .refine(
    (attr) => attr.value === null || attr.evidence !== null,
    "Non-null attributes must cite a valid evidence source.",
  );

export const AiAttributesSchema = z
  .object({
    color: AttributeWithEvidenceSchema,
    material: AttributeWithEvidenceSchema,
    fit: AttributeWithEvidenceSchema,
    pattern: AttributeWithEvidenceSchema,
  })
  .strict();

export const AiEnrichmentOutputSchema = z
  .object({
    title: z.string().trim().min(3).max(150).nullable(),
    description: z.string().trim().min(10).max(5000).nullable(),
    highlights: z.array(z.string().trim().min(3).max(200)).max(8).default([]),
    seoTitle: z.string().trim().min(3).max(70).nullable(),
    seoDescription: z.string().trim().min(10).max(170).nullable(),
    tags: z.array(z.string().trim().min(1).max(60)).max(25).default([]),
    attributes: AiAttributesSchema,
    unsupportedFields: z.array(z.string().trim().min(1).max(60)).default([]),
    explanation: z.string().trim().min(3).max(600),
    fieldExplanations: z
      .record(z.string(), z.string().trim().min(3).max(300))
      .optional(),
  })
  .strict();

export type AiEnrichmentOutput = z.infer<typeof AiEnrichmentOutputSchema>;

export const EnrichableFieldSchema = z.enum([
  "title",
  "description",
  "highlights",
  "seoTitle",
  "seoDescription",
  "tags",
  "color",
  "material",
  "fit",
  "pattern",
]);

export type EnrichableField = z.infer<typeof EnrichableFieldSchema>;

export const DEFAULT_ENRICHABLE_FIELDS: EnrichableField[] = [
  "title",
  "description",
  "highlights",
  "seoTitle",
  "seoDescription",
  "tags",
  "color",
  "material",
  "fit",
  "pattern",
];
