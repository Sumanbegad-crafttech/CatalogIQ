import { MATERIAL_KEYWORDS } from "../rules/constants";
import type { EnrichableField } from "../schemas/ai-enrichment.schema";

export interface PromptProductInput {
  title: string;
  descriptionText: string;
  productType: string | null;
  category: string | null;
  vendor: string | null;
  tags: string[];
  variants: Array<{
    selectedOptions: Array<{ name: string; value: string }>;
  }>;
  metafields: Array<{ namespace: string; key: string; value: string }>;
}

export interface MerchantPromptInstructions {
  tone?: string;
  language?: string;
  bannedWords?: string[];
  extraNotes?: string;
}

export const SYSTEM_PROMPT = `You are CatalogIQ, a strict product data quality assistant for Shopify fashion and apparel stores.

NON-NEGOTIABLE RULES:
1. Respond with valid JSON ONLY. No markdown code fences, no commentary outside JSON.
2. NEVER invent product facts: materials, fiber percentages, fit, dimensions, sizing, certifications (e.g. GOTS, OEKO-TEX, organic, Fair Trade), compatibility, or performance claims (e.g. waterproof, UV-proof, wrinkle-free).
3. If a factual attribute (color, material, fit, pattern) is NOT clearly stated in the source product data, return { "value": null, "evidence": null } and include that field name in "unsupportedFields".
4. Every non-null attribute MUST cite its exact evidence source: "title", "description", "variant_option", "tag", "metafield", or "merchant_input".
5. Preserve all important original product facts. Do not silently drop facts.
6. Separate factual details from tasteful marketing phrasing. No keyword stuffing.
7. Respect SEO length limits: seoTitle <= 60 characters, seoDescription <= 160 characters.
8. Do not promise search rankings, traffic, or sales outcomes.

REQUIRED JSON SHAPE (no extra keys allowed):
{
  "title": string | null,
  "description": string | null,
  "highlights": string[],
  "seoTitle": string | null,
  "seoDescription": string | null,
  "tags": string[],
  "attributes": {
    "color": { "value": string | null, "evidence": "title" | "description" | "variant_option" | "tag" | "metafield" | "merchant_input" | null },
    "material": { "value": string | null, "evidence": "title" | "description" | "variant_option" | "tag" | "metafield" | "merchant_input" | null },
    "fit": { "value": string | null, "evidence": "title" | "description" | "variant_option" | "tag" | "metafield" | "merchant_input" | null },
    "pattern": { "value": string | null, "evidence": "title" | "description" | "variant_option" | "tag" | "metafield" | "merchant_input" | null }
  },
  "unsupportedFields": string[],
  "explanation": string,
  "fieldExplanations": {
    "<fieldKey>": "1-2 short lines specific to this product and field: what changed and why"
  }
}`;

export function buildEnrichmentPrompt(
  product: PromptProductInput,
  requestedFields: EnrichableField[],
  instructions: MerchantPromptInstructions = {},
): string {
  const variantOptions = product.variants
    .flatMap((v) => v.selectedOptions)
    .reduce<Record<string, Set<string>>>((acc, opt) => {
      const key = opt.name.trim();
      if (!key || !opt.value.trim()) return acc;
      acc[key] = acc[key] ?? new Set<string>();
      acc[key].add(opt.value.trim());
      return acc;
    }, {});

  const compactOptions = Object.fromEntries(
    Object.entries(variantOptions).map(([k, set]) => [k, Array.from(set)]),
  );

  const payload = {
    sourceProduct: {
      title: product.title,
      existingDescription: product.descriptionText || null,
      productType: product.productType,
      category: product.category,
      vendor: product.vendor,
      tags: product.tags,
      variantOptions: compactOptions,
      metafields: product.metafields.map((m) => ({
        key: `${m.namespace}.${m.key}`,
        value: m.value,
      })),
    },
    requestedFields,
    merchantInstructions: {
      tone: instructions.tone ?? "clear, accurate, modern apparel brand",
      language: instructions.language ?? "English",
      bannedWords: instructions.bannedWords ?? [],
      extraNotes: instructions.extraNotes ?? null,
    },
  };

  return `Improve only the requested fields using strictly the facts present in sourceProduct. For fields not requested, return null (or [] for arrays).\n\n${JSON.stringify(payload, null, 2)}`;
}

export function buildRepairPrompt(
  invalidRawOutput: string,
  validationError: string,
): string {
  return `Your previous response failed strict JSON schema validation.\nValidation error: ${validationError}\n\nFix the JSON so it strictly matches the required schema with NO extra keys, NO markdown fences, and NO invented facts.\n\nPrevious output:\n${invalidRawOutput.slice(0, 4000)}`;
}

/**
 * Safely removes markdown code fences (```json ... ```) around model output.
 */
export function stripCodeFences(raw: string): string {
  const trimmed = raw.trim();
  const fenceMatch = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  return (fenceMatch ? fenceMatch[1] : trimmed).trim();
}

const CERTIFICATION_KEYWORDS = [
  "gots",
  "oeko-tex",
  "oeko tex",
  "fair trade",
  "bluesign",
  "b corp",
  "usda organic",
  "certified organic",
  "cruelty-free",
  "vegan certified",
  "waterproof",
  "uv-proof",
  "hypoallergenic",
];

/**
 * Builds normalized lowercase text of all known facts for a product.
 */
export function buildSourceCorpus(product: PromptProductInput): string {
  const variants = product.variants
    .flatMap((v) => v.selectedOptions.map((o) => `${o.name} ${o.value}`))
    .join(" ");
  const metafields = product.metafields
    .map((m) => `${m.namespace} ${m.key} ${m.value}`)
    .join(" ");

  return `${product.title} ${product.descriptionText} ${product.productType ?? ""} ${product.category ?? ""} ${product.vendor ?? ""} ${product.tags.join(" ")} ${variants} ${metafields}`.toLowerCase();
}

/**
 * Post-check for unsupported factual claims in an AI-generated value.
 * Flags materials, fiber percentages, certifications, or measurements that
 * do not appear in the source product data.
 */
export function detectUnsupportedClaims(
  suggestedText: string,
  sourceProduct: PromptProductInput,
): string[] {
  if (!suggestedText.trim()) return [];

  const suggestion = suggestedText.toLowerCase();
  const corpus = buildSourceCorpus(sourceProduct);
  const flagged: string[] = [];

  // 1. Material mentions not present in source data
  for (const material of MATERIAL_KEYWORDS) {
    const regex = new RegExp(`\\b${material}\\b`, "i");
    if (regex.test(suggestion) && !regex.test(corpus)) {
      flagged.push(`material:${material}`);
    }
  }

  // 2. Percentages (e.g. "100%", "95%") not present in source data
  const pctMatches = suggestion.match(/\b\d{1,3}\s*%/g) ?? [];
  for (const pct of pctMatches) {
    const normalizedPct = pct.replace(/\s+/g, "");
    const normalizedCorpus = corpus.replace(/\s+/g, "");
    if (!normalizedCorpus.includes(normalizedPct)) {
      flagged.push(`percentage:${normalizedPct}`);
    }
  }

  // 3. Certifications & performance claims not present in source data
  for (const cert of CERTIFICATION_KEYWORDS) {
    if (suggestion.includes(cert) && !corpus.includes(cert)) {
      flagged.push(`claim:${cert}`);
    }
  }

  // 4. Measurements (e.g. "12 cm", "30 inches", "240 gsm", "500 g") not present in source
  const measureMatches =
    suggestion.match(/\b\d+(?:\.\d+)?\s*(?:cm|mm|in|inch|inches|ft|gsm|oz|kg|g|ml)\b/gi) ??
    [];
  for (const m of measureMatches) {
    const normalized = m.toLowerCase().replace(/\s+/g, "");
    const normalizedCorpus = corpus.replace(/\s+/g, "");
    if (!normalizedCorpus.includes(normalized)) {
      flagged.push(`measurement:${m.trim()}`);
    }
  }

  return Array.from(new Set(flagged));
}
