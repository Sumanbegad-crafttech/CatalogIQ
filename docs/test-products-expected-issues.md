# Test Products CSV — Expected Audit Issues (Phase 4 Reference)

Use [test-products.csv](file:///d:/catalogIQ/docs/test-products.csv) to populate your Shopify development store with **25 fashion products** (11 complete/good products and 14 deliberately flawed products).

## How to Import into Shopify Admin
1. Open your **Shopify Development Store Admin**.
2. Go to **Products** → click **Import** (top right).
3. Click **Add file** and select `docs/test-products.csv`.
4. Leave *"Overwrite products with matching handles"* unchecked (or check it if re-importing).
5. Click **Upload and preview** → verify the product count (~25 products) → click **Import products**.
6. Wait 1–2 minutes for Shopify to process the CSV and confirm the products appear under **Products**.
7. Open **CatalogIQ** inside Shopify Admin and click **Sync Products**.

> **Tip:** Products use `placehold.co` image URLs for quick dev-store testing so Shopify can fetch sample thumbnails automatically.

---

## Good / Complete Products (11)
These products should produce **zero `ERROR` issues** in Phase 4:
1. `classic-cotton-crew-tee` — Complete cotton tee with S/M/L, navy/black, image + alt, SEO, tags, category, material/fit/pattern tags.
2. `slim-stretch-selvedge-jeans` — Complete denim jeans with 30/32/34, image + alt, SEO, tags, category.
3. `floral-midi-wrap-dress` — Complete floral linen wrap dress.
4. `tailored-wool-blazer` — Complete tailored wool blend blazer.
5. `minimal-leather-sneaker` — Complete leather sneakers (sizes 8/9/10).
6. `merino-ribbed-beanie` — Complete merino wool beanie.
7. `linen-relaxed-button-shirt` — Complete washed linen shirt.
8. `ribbed-knit-midi-skirt` — Complete cotton-modal midi skirt.
9. `fleece-zip-hoodie` — Complete brushed cotton fleece zip hoodie.
10. `suede-chelsea-boot` — Complete suede Chelsea boots.
11. `tote-canvas-bag` — Complete organic canvas everyday tote bag.

---

## Deliberately Flawed Products (14)

| # | Handle | Deliberate Flaws | Expected Rule Codes (Phase 4) |
|---|---|---|---|
| 1 | `tee-short-title` | Title is only `"Tee"` (3 chars); missing SEO title & description; missing material/fit/pattern | `TITLE_TOO_SHORT`, `SEO_TITLE_MISSING`, `SEO_DESCRIPTION_MISSING`, `MATERIAL_MISSING`, `FIT_MISSING`, `PATTERN_MISSING` |
| 2 | `jeans-no-description` | Empty description; missing SEO description | `DESCRIPTION_MISSING`, `SEO_DESCRIPTION_MISSING` |
| 3 | `dress-no-image` | No product image at all | `IMAGE_MISSING` |
| 4 | `shirt-inconsistent-tags` | Tags `"Blue-Shirt, blue shirt, BLUE"` (case, separator, near-duplicate); image missing alt text | `TAGS_INCONSISTENT`, `IMAGE_ALT_MISSING` |
| 5 | `hoodie-inconsistent-sizes` | Variant sizes `"M"` vs `"Medium"` and colors `"Black"` vs `"black"` | `VARIANT_OPTIONS_INCONSISTENT` |
| 6 | `jacket-no-tags` | Empty tags; missing category; missing image alt text; missing SEO title & description | `TAGS_MISSING`, `CATEGORY_MISSING`, `IMAGE_ALT_MISSING`, `SEO_TITLE_MISSING`, `SEO_DESCRIPTION_MISSING` |
| 7 | `shorts-short-desc` | Description is only `"Easy summer shorts."` (3 words); missing SEO | `DESCRIPTION_TOO_SHORT`, `SEO_TITLE_MISSING`, `SEO_DESCRIPTION_MISSING` |
| 8 | `sweater-missing-alt` | Image present without alt text; missing material | `IMAGE_ALT_MISSING`, `MATERIAL_MISSING` |
| 9 | `scarf-missing-seo` | Missing SEO title & description | `SEO_TITLE_MISSING`, `SEO_DESCRIPTION_MISSING` |
| 10 | `loafers-no-category-type` | Missing category & productType | `CATEGORY_MISSING`, `PRODUCT_TYPE_MISSING` |
| 11 | `cap-long-seo` | SEO title > 60 chars and SEO description > 160 chars | `SEO_LENGTH_WARNING` |
| 12 | `belt-empty-option` | Variant `Size` option value is empty | `VARIANT_OPTION_VALUE_EMPTY`, `SIZE_MISSING` |
| 13 | `polo-missing-attrs` | Missing material, fit, pattern attributes in description/tags | `MATERIAL_MISSING`, `FIT_MISSING`, `PATTERN_MISSING` |
| 14 | `socks-minimal-data` | Short title (`"Crew Socks"`), empty description, no image, no tags, no category, no productType, no SEO | `DESCRIPTION_MISSING`, `IMAGE_MISSING`, `TAGS_MISSING`, `CATEGORY_MISSING`, `PRODUCT_TYPE_MISSING`, `SEO_TITLE_MISSING`, `SEO_DESCRIPTION_MISSING` |
