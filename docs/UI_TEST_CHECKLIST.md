# CatalogIQ — Phase 5 Manual UI Test Checklist

Run the app inside Shopify Admin using:
```powershell
npx.cmd shopify app dev --use-localhost -c local
```
(Or with `ngrok` tunnel when testing live webhooks.)

## 1. Navigation & Layout
- [ ] Sidebar navigation shows: **Dashboard**, **Products / Audit**, **AI Suggestions**, **Bulk Optimization**, **Reports**, **Settings**.
- [ ] **AI Suggestions**, **Bulk Optimization**, **Reports**, and **Settings** open cleanly with a *Coming soon* empty state (no errors).
- [ ] Layout fits cleanly inside Shopify Admin at standard desktop widths (1280px, 1440px) with no horizontal clipping.

## 2. First-Run Onboarding (Empty Store)
- [ ] On a fresh store with 0 products and 0 scans, the onboarding card explains what CatalogIQ checks and notes that AI suggestions require merchant review.
- [ ] Catalog type dropdown defaults to **Fashion & Apparel**.
- [ ] Clicking **Start first scan** triggers the product import job and shows live progress.

## 3. Dashboard (`/app`)
- [ ] Shows real counts (no fake/sample numbers): Total Products, Products Scanned, No Issues Detected, Products With Issues, Open Issues, Catalog Health Score.
- [ ] Shows the transparency note stating the score does not guarantee rankings or sales.
- [ ] Clicking **Sync Products** starts an import job with live progress bar.
- [ ] Clicking **Run Audit** starts an audit job with live progress bar.
- [ ] **Recently Scanned Products** lists scanned items with links to product detail.
- [ ] **Scan History** shows date, status, processed count, issues found, and catalog score.

## 4. Products / Audit (`/app/products`)
- [ ] Search box filters by title, product type, or vendor.
- [ ] Filter dropdown works for: All, With any open issue, Missing/short descriptions, Missing attributes/category, Missing/long SEO, Variant inconsistencies, Image/alt text issues.
- [ ] Severity filter works for: All, Errors only, Warnings only, Suggestions only.
- [ ] Issue count badges (Error / Warn / Tip) and product health score display accurately.
- [ ] Pagination buttons appear and navigate cleanly when > 20 products exist.

## 5. Product Detail (`/app/products/:id`)
- [ ] Displays product metadata (status, category, product type, vendor, variants/images count, tags, SEO title/description).
- [ ] Displays **Health Score**, **Open Issues**, and **Resolved History** (if any).
- [ ] Each issue shows severity badge, **Rule** badge, affected field, issue code, message, *Why flagged*, and *How to fix*.
- [ ] **Open in Shopify Admin** opens the correct product page in a new tab.

## 6. AI Suggestions Tabbed Workflow (`/app/suggestions`)
- [ ] Workflow stepper displays **1. Generate → 2. Review → 3. Apply** at the top.
- [ ] Tabs show live counts and persist active tab in the URL (`?tab=pending|approved|applied|rejected|failed`):
  - **Pending review** (default)
  - **Approved (ready to apply)**
  - **Applied**
  - **Rejected**
  - **Failed**
- [ ] Search, product dropdown, field dropdown, and pagination work on every tab.
- [ ] **Pending review**: Approve, Edit & Approve, Reject, and bulk select actions work.
- [ ] **Approved**: Shows final value (merchant-edited value wins), **Move back to pending**, **Apply to Shopify**, **Apply selected**, **Apply all approved**, and confirmation dialog with before/after preview + affected product/field counts.
- [ ] **Applied**: Strictly read-only history (product, field, previous value, new value, applied date; no Revert button).
- [ ] **Rejected**: Shows rejection date and **Restore to pending** (never shows Apply directly).
- [ ] **Failed**: Shows plain-language error message and **Retry** button.
- [ ] Consistent status badge colors appear across all tabs.
