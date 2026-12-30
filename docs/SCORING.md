# CatalogIQ — Scoring Formula & Rule Weights

> **Transparency Notice:** The Catalog Health Score measures **only** the deterministic data-quality rules defined inside CatalogIQ. It is **not** a Google ranking score, marketplace score, or guarantee of search rankings, traffic, conversion, or sales.

---

## 1. Product Health Score Formula

For any single product:

```text
Product Score = (Sum of weights of PASSED applicable rules / Sum of weights of ALL applicable rules) × 100
```

- Rounded to **1 decimal place** (`Math.round(raw * 10) / 10`).
- If a product has **0 applicable rules**, the score defaults to `100`.
- **Non-applicable rules do NOT penalize a product** (for example, `FIT_MISSING` and `PATTERN_MISSING` are skipped for footwear and accessories like belts, hats, and bags; `TITLE_TOO_SHORT` is skipped when `TITLE_MISSING` already applies).

### Example (Hand Calculation)
Suppose a product has 4 applicable rules:
- `TITLE_MISSING` (weight `3`) → **PASS** (+3)
- `DESCRIPTION_MISSING` (weight `3`) → **FAIL** (+0)
- `IMAGE_MISSING` (weight `3`) → **PASS** (+3)
- `SEO_TITLE_MISSING` (weight `1.5`) → **FAIL** (+0)

```text
Total applicable weight = 3 + 3 + 3 + 1.5 = 10.5
Passed weight           = 3 + 3           = 6.0
Product Score           = (6.0 / 10.5) × 100 = 57.1
```

---

## 2. Catalog Health Score Formula

For an entire store scan:

```text
Catalog Score = Arithmetic mean (average) of all scanned Product Scores
```

- Rounded to **1 decimal place**.
- If **0 products** were scanned, Catalog Score is `null`.

---

## 3. Rule Weights & Thresholds

| Rule Code | Category | Field | Severity | Weight | Rationale |
|---|---|---|---|---:|---|
| `TITLE_MISSING` | Common | `title` | `ERROR` | `3.0` | Essential for storefront clarity |
| `DESCRIPTION_MISSING` | Common | `description` | `ERROR` | `3.0` | Essential product information |
| `IMAGE_MISSING` | Common | `images` | `ERROR` | `3.0` | Storefront readiness critical gap |
| `VARIANT_OPTION_VALUE_EMPTY` | Common | `variants` | `ERROR` | `2.0` | Breaks variant selectors |
| `VARIANT_OPTIONS_INCONSISTENT` | Common | `variants` | `WARNING` | `2.0` | Splits filter values (e.g., `M` vs `Medium`) |
| `TITLE_TOO_SHORT` | Common | `title` | `WARNING` | `1.5` | Min length: `10` chars |
| `DESCRIPTION_TOO_SHORT` | Common | `description` | `WARNING` | `1.5` | Min words: `20` words |
| `CATEGORY_MISSING` | Common | `category` | `WARNING` | `1.5` | Taxonomy organization |
| `SEO_TITLE_MISSING` | Common | `seoTitle` | `WARNING` | `1.5` | Search metadata completeness |
| `SEO_DESCRIPTION_MISSING` | Common | `seoDescription` | `WARNING` | `1.5` | Search metadata completeness |
| `SIZE_MISSING` | Apparel | `size` | `WARNING` | `1.5` | Core fashion attribute |
| `COLOR_MISSING` | Apparel | `color` | `WARNING` | `1.5` | Core fashion attribute |
| `MATERIAL_MISSING` | Apparel | `material` | `WARNING` | `1.5` | Core fashion attribute |
| `IMAGE_ALT_MISSING` | Common | `imageAltText` | `WARNING` | `1.0` | Accessibility & image context |
| `PRODUCT_TYPE_MISSING` | Common | `productType` | `WARNING` | `1.0` | Collection & filter hygiene |
| `TAGS_MISSING` | Common | `tags` | `WARNING` | `1.0` | Organization & filtering |
| `TAGS_INCONSISTENT` | Common | `tags` | `WARNING` | `1.0` | Duplicate/mixed-case/separator tags |
| `FIT_MISSING` | Apparel (garments) | `fit` | `WARNING` | `1.0` | Garment sizing context |
| `SEO_LENGTH_WARNING` | Common | `seo` | `SUGGESTION` | `0.5` | Max title `60` / desc `160` chars |
| `PATTERN_MISSING` | Apparel (garments) | `pattern` | `SUGGESTION` | `0.5` | Optional fashion filter attribute |
