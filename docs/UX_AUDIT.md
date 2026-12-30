# CatalogIQ — Full App UX Audit (`docs/UX_AUDIT.md`)

> Target user: A busy, non-technical fashion store owner inside Shopify Admin.  
> Every screen should answer in **5 seconds**: *Where am I? What is the problem? What should I do next?*

---

## Screen 1 — Global Navigation (`app/routes/app.tsx`)

| Problem | Planned Fix |
|---|---|
| Nav says `Dashboard` and `Products / Audit` (technical phrasing). | Rename to plain, short labels: **Home**, **Products and Issues**, **AI Suggestions**, **Bulk Optimization**, **Reports**, **Settings** (exact order). |
| No global help link or consistent design tokens. | Create shared lightweight UI helper components (`StatusBadge`, `SeverityBadge`, `ConfirmModal`, `SkeletonBlock`, `HelpBanner`) used everywhere. |

---

## Screen 2 — Home Dashboard (`app/routes/app._index.tsx`)

| Problem | Planned Fix |
|---|---|
| Page heading is `CatalogIQ Dashboard` and primary button is always `Run Audit` regardless of store state. | Use dynamic **single primary call to action** based on real store state: no products → **Import products**; products but no scan → **Run first scan**; issues found → **Fix top issues**; suggestions waiting → **Review suggestions**; approved changes waiting → **Apply changes**. |
| No "Next best step" card at the top. | Add a prominent **Next best step** card answering what to do next in one sentence with one primary button. |
| Onboarding shows only a paragraph + dropdown — not a dismissible 3-step checklist. | Replace with a **3-step setup checklist** (**1. Import products**, **2. Scan catalog**, **3. Review suggestions**) showing live completion progress and a **Dismiss** button once complete (stored via URL/session-free UI state or `Shop.settings` without schema changes). |
| Raw technical job strings (`PRODUCT_IMPORT — COMPLETED_WITH_ERRORS`, `CATALOG_AUDIT — RUNNING`) and no friendly background message. | Map job types/statuses to plain English (e.g., *Importing products…*) and add: **"You can leave this page, we will keep working."** Show a toast when a job finishes. |
| Uses jargon ("audit", "deterministic quality rules", "background job"). | Replace with friendly store-owner language ("check your products", "product data score", "Fix issues"). Add a short one-line explanation under **Product data score**. |

---

## Screen 3 — Products and Issues (`app/routes/app.products._index.tsx`)

| Problem | Planned Fix |
|---|---|
| Title says `Products / Audit` (technical). | Rename to **Products and Issues**. |
| Filters are hidden in a `<select>` dropdown requiring an extra click on `Apply Filters`. | Add one-click **filter chips** (All, Needs attention, Missing description, Missing details, Missing SEO, Size/color mismatch, Image issues) + severity chips (**Errors**, **Warnings**, **Tips**). |
| Search requires manual submit (no debounce). | Add **debounced live search** (300ms) synced to URL query params so typing updates smoothly without jarring jumps. |
| Severity badges rely heavily on color + short text (`Warn`, `Tip`). | Show **icon + clear text** (`⛔ Error`, `⚠ Warning`, `💡 Suggestion`) with high contrast for accessibility. |
| Score column shows only a raw number (e.g. `57.1`) with no meaning. | Show score + short human label (e.g. **57 · Needs work (5 issues)**, **100 · Store-ready**). |
| No direct **Fix this** action button per row. | Add a clear **Fix issues →** link/button leading directly to the product detail page. |
| No help link or skeleton/loading state during navigation. | Add subtle loading indicator / skeleton rows while navigating (`useNavigation().state === "loading"`) and a concise **Help** panel at the bottom. |

---

## Screen 4 — Product Detail (`app/routes/app.products.$id.tsx`)

| Problem | Planned Fix |
|---|---|
| Heading/labels say `Audit Summary`, `RULE`, `issueCode`, `NEEDS_CONFIRMATION`, `PENDING (read-only preview)`. | Translate to plain English (`Product Check`, `Quality check`, `Needs your check`, `Waiting for review`). Move technical rule codes into subtle muted secondary text. |
| Issues don't have a direct **Fix this** button. | Add a **Fix this** action on each issue: opens Shopify Admin for image/variant/category issues, or triggers/scrolls to **Generate suggestions** for text/SEO/attribute issues. |
| Raw provider error text can appear if AI fails (`Product cmy9... HTTP 404...`). | Wrap errors in plain language with a suggested next step (e.g., *"We couldn't generate suggestions right now. Try again in a moment or check Settings."*). |
| Success/completion feedback has no toast. | Trigger Shopify App Bridge toast (`shopify.toast.show(...)`) when suggestions finish generating. |
| Inconsistent status badges compared to AI Suggestions page. | Reuse the shared `SuggestionStatusBadge` component. |

---

## Screen 5 — AI Suggestions (`app/routes/app.suggestions.tsx`)

| Problem | Planned Fix |
|---|---|
| Recently redesigned with 5 tabs (`Pending review`, `Approved`, `Applied`, `Rejected`, `Failed`) and confirmation dialog — good foundation! | Add **toast notifications** on Approve / Reject / Apply / Restore success, **debounced search**, **keyboard focus ring styling**, and plain-language **Help** note. |
| Uses raw `fieldKey` (`seoTitle`, `seoDescription`, `productType`) in labels/dropdowns. | Map to friendly field names (**Title**, **Description**, **Highlights**, **Search title**, **Search description**, **Tags**, **Color**, **Material**, **Fit**, **Pattern**). |
| Confirmation dialog lacks `Escape` key close and auto-focus polish. | Support `Escape` key to close and clear accessible button focus styles. |
| Loading state uses plain text (`Processing request...`). | Upgrade to a clean skeleton/progress indicator card with *"You can leave this page, we will keep working"* for bulk applies. |

---

## Screen 6 — Bulk Optimization (`app/routes/app.bulk.tsx`)

| Problem | Planned Fix |
|---|---|
| `Apply X approved change(s) to Shopify` fires immediately with **NO confirmation dialog**! | Add the shared **ConfirmModal** showing product count, field count, and before/after preview before writing to Shopify. |
| Checkbox field labels use raw keys (`seoTitle`, `seoDescription`). | Use friendly field labels (**Search title**, **Search description**, etc.) with short helper text under Step 1. |
| Long product / suggestion lists have no pagination (only `max-height` scroll container). | Add clean **pagination** (or "Load more" / page controls) so large catalogs stay fast and avoid layout jumps. |
| Raw job statuses (`COMPLETED_WITH_ERRORS`, `AI_ENRICHMENT`, `BULK_UPDATE`). | Display friendly job labels, progress bar, and *"You can leave this page, we will keep working."* Add success toast when finished. |
| Uses plain text `Status` / `OK` in history table instead of shared badges. | Reuse shared `StatusBadge` component. |

---

## Screen 7 — Reports (`app/routes/app.reports.tsx`)

| Problem | Planned Fix |
|---|---|
| Labels use raw status enums (`COMPLETED`, `SUCCESS`, `FAILED`) and jargon (`docs/SCORING.md` code path). | Replace with plain-English badges (`Completed`, `Applied`, `Needs retry`) and link/explain the **Product data score** simply in one line. |
| Empty states are plain one-line text with no next action button. | Add friendly empty states with a clear link to **Home** or **Products and Issues**. |
| No Help hint explaining what "Before vs Latest score" means. | Add concise helper text under the score trend chart + a short **Help** box at the bottom. |

---

## Screen 8 — Settings (`app/routes/app.settings.tsx`)

| Problem | Planned Fix |
|---|---|
| `Save` and `Switch to <Plan>` submit directly with no inline confirmation for plan changes. | Add a **confirmation dialog** before changing plans and show a **toast** when settings save. |
| Technical wording (`isTest`, `Tokens Used`, `PRODUCT_IMPORT`, `docs/SCORING.md`, `shop/redact`). | Translate to plain merchant English (*Dev test mode*, *AI usage this month*, *Last product import*) and move technical webhook names into subtle secondary text. |
| `Current Plan` uses raw button styling instead of Polaris-consistent visual hierarchy. | Align spacing, button hierarchy, focus outlines, and status badges with the rest of the app. |

---

## Cross-App Consistency & Accessibility Plan
1. **Shared UI components (`app/components/ui.tsx`):**
   - `SeverityBadge` (icon + text, WCAG AA contrast — never color alone)
   - `JobStatusBadge` (plain-language status for background jobs & scans)
   - `UpdateStatusBadge` (plain-language status for update history)
   - `ConfirmModal` (accessible dialog with `Escape` key support)
   - `SkeletonLines` (clean loading skeleton replacing blank screens)
   - `HelpTip` / `PageHelpSection` (concise plain-language help on every screen)
   - `formatFieldLabel(fieldKey)` and `formatScoreSummary(score, issueCount)` helpers
2. **Focus & Narrow Viewport Polish (`app/routes/app.css` or inline globals):**
   - Visible `:focus-visible` outlines on interactive buttons, inputs, links, and checkboxes.
   - Responsive grids/wrapping so narrow Shopify Admin widths never cause horizontal page scrolling.
3. **No business logic, database schema, security rule, or AI behavior changes.** All existing 69 tests will remain untouched and passing.
