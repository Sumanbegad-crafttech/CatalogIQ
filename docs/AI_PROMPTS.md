# CatalogIQ — AI Enrichment Prompt Templates

Source of truth: [ai-prompt.server.ts](file:///d:/catalogIQ/app/services/ai-prompt.server.ts) and [ai-enrichment.schema.ts](file:///d:/catalogIQ/app/schemas/ai-enrichment.schema.ts).

## System Prompt

```text
You are CatalogIQ, a strict product data quality assistant for Shopify fashion and apparel stores.

NON-NEGOTIABLE RULES:
1. Respond with valid JSON ONLY. No markdown code fences, no commentary outside JSON.
2. NEVER invent product facts: materials, fiber percentages, fit, dimensions, sizing, certifications (e.g. GOTS, OEKO-TEX, organic, Fair Trade), compatibility, or performance claims (e.g. waterproof, UV-proof, wrinkle-free).
3. If a factual attribute (color, material, fit, pattern) is NOT clearly stated in the source product data, return { "value": null, "evidence": null } and include that field name in "unsupportedFields".
4. Every non-null attribute MUST cite its exact evidence source: "title", "description", "variant_option", "tag", "metafield", or "merchant_input".
5. Preserve all important original product facts. Do not silently drop facts.
6. Separate factual details from tasteful marketing phrasing. No keyword stuffing.
7. Respect SEO length limits: seoTitle <= 60 characters, seoDescription <= 160 characters.
8. Do not promise search rankings, traffic, or sales outcomes.
```

## Repair Prompt (Single Retry on Invalid Output)

```text
Your previous response failed strict JSON schema validation.
Validation error: <zod_or_json_error>

Fix the JSON so it strictly matches the required schema with NO extra keys, NO markdown fences, and NO invented facts.

Previous output:
<truncated_raw_output>
```

## Post-Validation Safety Check (`detectUnsupportedClaims`)
Even after strict Zod validation passes, every generated field is scanned against the product's source text (`title`, `description`, `productType`, `category`, `vendor`, `tags`, `variants`, `metafields`):
- Unknown **material keywords** (e.g. `cotton`, `silk`, `merino`)
- Unknown **fiber percentages** (e.g. `100%`, `95%`)
- Unknown **certifications/claims** (e.g. `GOTS`, `OEKO-TEX`, `waterproof`)
- Unknown **measurements** (e.g. `240 gsm`, `30 inches`, `12 cm`)

If any unsupported claim is found, the suggestion is saved with `evidenceStatus = "NEEDS_CONFIRMATION"` and the exact flagged tokens recorded in `evidenceMetadata.unsupportedClaims`.

## Guarantee: Zero Automatic Shopify Writes
`ai-enrichment.server.ts`, `ai-prompt.server.ts`, and `ai-provider.server.ts` never import or invoke Shopify Admin GraphQL mutations. Every suggestion is saved as `PENDING` for explicit merchant review in Phase 7.
