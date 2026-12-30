# Manual Test Script — Phase 8 (Development Store Only)

> **Warning:** Run this test ONLY on your Shopify **development store**, never on a live merchant store.

## Part A — Single-Product Update
1. Open **CatalogIQ** in Shopify Admin (`npx.cmd shopify app dev --use-localhost -c local`).
2. Go to **Products / Audit** and pick one flawed product (for example, `High Rise Wide Leg Denim Jeans`).
3. Click **Generate suggestions** and wait for `PENDING` drafts to appear.
4. Open **AI Suggestions**.
5. Pick **one** suggestion (e.g., `seoTitle` or `title`):
   - Click **Edit & Approve**, make a small recognizable tweak (e.g., add `| Test`), and click **Save & Approve**.
6. Pick **another** suggestion (e.g., `tags`):
   - Click **Reject** and confirm the **Apply to Shopify** button does **NOT** appear on it.
7. On the `EDITED_APPROVED` suggestion, verify the before/after values and click **Apply to Shopify**.
8. Open the product in **Shopify Admin** (`Open in Shopify Admin` button) and confirm:
   - Your **merchant-edited** value appears in Shopify Admin.
   - The **rejected** suggestion was NOT applied.
9. Return to **Bulk Optimization → Recent Update Results** and verify a `SUCCESS` row exists.

## Part B — Bulk Update & Re-scan
1. Confirm **Part A** succeeded on the dev store first.
2. In **Bulk Optimization**, select 2–3 products and fields, then click **Generate suggestions**.
3. Open **AI Suggestions** and approve 2–3 suggestions (leave at least 1 `PENDING` and 1 `REJECTED`).
4. In **Bulk Optimization**, select the approved suggestions and click **Apply approved changes to Shopify**.
5. Watch the live batch job status finish and inspect **Recent Update Results** (confirm per-product, per-field status).
6. On **Dashboard**, click **Run Audit** and confirm previously flagged issues for updated fields are now marked **`RESOLVED`**.
