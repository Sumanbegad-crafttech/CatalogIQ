# CatalogIQ — Simplification Plan (Step 1 Audit)

Goal: A lean, calm Shopify embedded app with only essential features.
**Safety guarantees (unchanged):** approval before apply, confirmation dialogs, authenticated `shopId` scoping, server-enforced usage limits, privacy webhooks, database schema/migrations, and all existing tests for kept behavior.

---

## 1. REMOVE List (UI, Duplicates & Dead Code)

| Screen / File | Element | Reason |
| --- | --- | --- |
| All 7 pages | Per-page `PageHelpSection` ("Need help?") card (7 cards total) | Repetitive clutter on every screen; replace with one quiet Help link in the app shell footer (`app.tsx`). |
| Home (`app._index.tsx`) | **Quick links** card (`slot="aside"`) | Duplicates filter chips on **Products and Issues** and the **AI Suggestions** tab. |
| Home (`app._index.tsx`) | **Recent activity** card (`slot="aside"`) | Duplicates active progress banners and **Reports** history tables. |
| Home (`app._index.tsx`) | Extra rows in **Recently scanned products** | Cap displayed rows to **5** for a cleaner dashboard scan. |
| Home (`app._index.tsx`) | Extra stat tile (`Waiting for review`) | Trim from **4 → 3** balanced tiles (`Products imported`, `Products with issues`, `Open issues`) using `.ciq-stat-grid--3`. Pending count stays visible in the Next Best Step card when waiting. |
| Products and Issues (`app.products._index.tsx`) | **Severity** chip row (`All severities`, `Errors`, `Warnings`, `Suggestions`) | Second chip row adds visual noise; users already see severity icons/counts on each row and filter chips above. Keep URL `?severity=` support in loader for deep links. |
| Product Detail (`app.products.$id.tsx`) | Oversized **Product snapshot** aside (5 separate paragraphs) | Condense to 1 compact 2–3 item line (`Type`, `Variants / Photos`, `Tags`) inside the score strip or small card. |
| Bulk Optimization (`app.bulk.tsx`) | **Recent update results** table | Exact duplicate of **Shopify update history** on **Reports**; replace with a single link to `/app/reports`. |
| Reports (`app.reports.tsx`) | 6 extra stat tiles (`AI drafts created`, `Approved`, `Rejected`, `Applied to Shopify`, `First scan score`, `Latest score`) | Trim from **11 → 5** essential tiles (`Products scanned`, `Issues found`, `Issues fixed`, `Still open`, `Score change`) in a single balanced row/grid. Keep the full-width **Product data score over time** chart. |
| Settings (`app.settings.tsx`) | **Help & FAQ** card (`PageHelpSection`) | Replaced by the single Help link; reduces bottom page length. |
| `app/components/ui.tsx` | `PageHelpSection` component | Dead code once removed from all 7 screens. |
| `app/services/approval.server.ts` | `listSuggestionsForShop` helper | Unused dead export (superseded by `listSuggestionsByTab`). |
| `app/styles/theme.css` | `.ciq-hero-card` (0 usages) | Dead CSS. Also remove any `.ciq-stat-grid` / `.ciq-compact-*` selectors that become unused after Step 2. |
| `scripts/` *(optional)* | `cleanup-duplicate-suggestions.mjs`, `cleanup-noop-suggestions.mjs` | One-off cleanup scripts; already executed (0 duplicates, 0 no-ops remain). |

**Total UI elements / blocks proposed for removal:** **16** (7 `Need help?` cards, 2 Home aside cards, 1 Home stat tile, Home list cap to 5, 1 severity chip row, 1 oversized Product snapshot aside, 1 duplicate Bulk history table, 6 extra Reports tiles, 1 Settings FAQ, plus dead component/helper/CSS).

---

## 2. KEEP List (Essential Core)

| Screen / Area | Kept Elements |
| --- | --- |
| App shell (`app.tsx`) | Navigation (`Home`, `Products and Issues`, `AI Suggestions`, `Bulk Optimization`, `Reports`, `Settings`), bottom Sidekick clearance (`.ciq-page-wrap`), and **1 quiet Help link** in the footer. |
| Home (`app._index.tsx`) | Dynamic **Next best step** card + primary CTA, active background progress bar, dismissible 3-step setup checklist, `ScoreGauge`, **3 stat tiles** (`Products imported`, `Products with issues`, `Open issues`), **Recently scanned products** (max 5). |
| Products and Issues (`app.products._index.tsx`) | Single compact card with View toggle (`By product` / `Group by issue type`), debounced search, primary filter chips, products table with score + clickable severity badges (`QuickFixModal`), pagination. |
| Product Detail (`app.products.$id.tsx`) | Prev/Next product nav, `ScoreGauge` + `"X of Y issues fixed"`, **Fix all with AI**, severity-grouped `#fix-panel` (`IssueRow` + `QuickFixModal`), drafts/approved list + batch confirm modal, compact product meta line, fixed history. |
| AI Suggestions (`app.suggestions.tsx`) | Stepper (`Generate → Review → Apply`), 5 URL-synced live-count tabs (`Pending`, `Approved`, `Applied`, `Rejected`, `Failed`), filters, before/after comparison + field-specific `"Why"`, Approve / Edit & Approve / Reject / Restore / Retry, `ConfirmModal`. |
| Bulk Optimization (`app.bulk.tsx`) | Dismissible finished job banner, Step 1 (batch draft suggestions), Step 2 (apply approved changes with `ConfirmModal`), pagination, link to Reports for history. |
| Reports (`app.reports.tsx`) | **5 essential stat tiles** (`Products scanned`, `Issues found`, `Issues fixed`, `Still open`, `Score change`), full-width `ScoreTrendChart` (accent + neutral grays), `Scan history`, `Shopify update history`. |
| Settings (`app.settings.tsx`) | Store connection, Catalog checks (`fashion` / `general`), **Current plan**, **AI usage this month** (progress bars), Plans grid with **`Test mode: billing is not live`** and `ConfirmModal`. |
| Backend, Safety & Routes | All auth/shop isolation, approval state machine, product-update safety + auto-resolve, billing limits, logger, privacy webhooks (`app.uninstalled`, `customers/*`, `shop/redact`), product webhooks, `/health`, all 12 Vitest test files, DB schema & migrations. |

---

## 3. Duplicate Features Identified

1. **Home Quick links** ↔ **Products and Issues filter chips** & **AI Suggestions tabs** → remove Home Quick links.
2. **Home Recent activity** ↔ **Reports history tables** & **live progress bars** → remove Home Recent activity.
3. **Bulk Optimization update results table** ↔ **Reports Shopify update history** → keep in Reports, link from Bulk.
4. **Per-page `Need help?` cards (×7)** ↔ **Single Help link** → replace with one footer link in `app.tsx`.
5. **Bulk Step 2 (Apply approved changes)** ↔ **AI Suggestions → Approved tab** *(optional note: both safely use the same server-side approval guard; kept in Bulk for large batches unless you want it removed too).*

---

## Approval Required
Reply **"Approved"** (or note any item you want to keep/cut, including whether to remove the `scripts/cleanup-*.mjs` files) to proceed with **Step 2**.
