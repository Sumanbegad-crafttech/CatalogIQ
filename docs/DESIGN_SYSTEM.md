# CatalogIQ — Design System (`docs/DESIGN_SYSTEM.md`)

> Aesthetic: **Calm, clean, premium, trustworthy — "quiet confidence."**  
> Generous whitespace, restrained color, crisp typographic hierarchy, native inside Shopify Admin in **light and dark mode**.

---

## 1. Polaris Web Component Strategy (Verified `shopify.dev`)
- Official Shopify guidance warns that internal `--p-*` custom properties inside Polaris Web Components are **private** and version-hashed (do not override or depend on them).
- **Primary strategy:** Use native Polaris Web Components (`<s-page>`, `<s-section>`, `<s-box>`, `<s-button>`, `<s-icon>`, `<s-link>`, `<s-paragraph>`) with supported props (`tone`, `variant`, `padding`, `borderWidth`, `borderRadius`, `background`) so they automatically inherit Shopify Admin's theme context.
- **Single source of truth for custom surfaces (`app/styles/theme.css`):** Define `--ciq-*` semantic variables strictly for custom HTML elements (score gauge SVG, trend chart, tables, filter chips, modals, skeleton loaders). **Zero hardcoded hex colors inside JSX components.**

### Admin Theme vs OS Theme Verification (`shopify.dev`)
- Official Shopify guidance confirms that Shopify currently does **not** expose a public runtime Admin light/dark theme toggle signal to cross-origin embedded app iframes.
- Therefore, blindly using `@media (prefers-color-scheme: dark)` would paint dark custom surfaces over a light Shopify Admin iframe whenever a user's OS is dark but Admin is light!
- **Decision:** Default `:root` tokens match Shopify Admin Light (`color-scheme: light`). Complete WCAG AA dark tokens live under `[data-ciq-theme="dark"]` so they can be activated immediately if Shopify exposes a public theme API or an opt-in preference.

| Shopify Admin | OS Setting | CatalogIQ Rendering | Result |
|---|---|---|---|
| Light | Light | Light Polaris + Light `--ciq-*` | Clean native match |
| Light | Dark | Light Polaris + Light `--ciq-*` | Clean native match (no dark-box-on-white clash) |
| Dark (future/opt-in) | Light | Dark tokens via `[data-ciq-theme="dark"]` | Cohesive WCAG AA dark |
| Dark (future/opt-in) | Dark | Dark tokens via `[data-ciq-theme="dark"]` | Cohesive WCAG AA dark |

---

## 2. Color Rules (Max 3 Colors Per Screen)
1. **Neutral base** — surface, subdued surface, border, primary text, muted text (adapts automatically to light & dark mode).
2. **ONE Accent color** (`--ciq-accent`) — primary highlights, active tabs/chips, links, chart line (`#005bd3` light / `#60a5fa` dark).
3. **Semantic colors ONLY for status meaning** — never decorative:
   - Critical / Error (`--ciq-critical`, `--ciq-critical-bg`)
   - Warning / Needs work (`--ciq-warning`, `--ciq-warning-bg`)
   - Success / Store-ready (`--ciq-success`, `--ciq-success-bg`)
   - Info / Suggestion (`--ciq-info`, `--ciq-info-bg`)
- **No gradients. No rainbow charts.** Charts use `--ciq-accent` + neutral grays only.

---

## 3. Spacing, Radius, Elevation & Motion Tokens (`app/styles/theme.css`)
- **Spacing scale:** `--ciq-space-1: 4px`, `--ciq-space-2: 8px`, `--ciq-space-3: 12px`, `--ciq-space-4: 16px`, `--ciq-space-6: 24px`, `--ciq-space-8: 32px`
- **Radius:** `--ciq-radius-sm: 6px`, `--ciq-radius-md: 10px`, `--ciq-radius-pill: 999px`
- **Border:** `--ciq-border: 1px solid var(--ciq-color-border)`
- **Elevation:** `--ciq-shadow-modal` (subtle, modals only)
- **Max content width:** `--ciq-max-width: 1080px`
- **Transitions:** `160ms ease` (disabled automatically under `@media (prefers-reduced-motion: reduce)`)
- **Score-band tokens:**
  - Good (`>= 85`): `--ciq-score-good` (semantic success)
  - Needs work (`60–84`): `--ciq-score-warn` (semantic warning)
  - Poor (`< 60`): `--ciq-score-poor` (semantic critical)

---

## 4. Typography Scale
| Role | Size | Weight | Line Height | Color Token |
|---|---:|---:|---:|---|
| Page title | `22px` (`<s-page>`) | `650` | `1.25` | `--ciq-text` |
| Section heading | `16px` | `600` | `1.35` | `--ciq-text` |
| Card heading | `14px` | `600` | `1.4` | `--ciq-text` |
| Body | `13.5px` | `400` | `1.5` | `--ciq-text` |
| Caption / helper | `12px` | `400` | `1.4` | `--ciq-text-muted` |
| KPI Number | `28px` | `650` | `1.1` | `--ciq-text` (`tabular-nums`) |

---

## 5. Consistent Page Skeleton (Every Screen)
1. **Page header:** Title + one-line purpose + **one** primary action on the right (quiet secondary actions).
2. **Optional summary strip:** 3–4 stat tiles or Score Gauge + concise context.
3. **Main content:** Clean card sections aligned to the same spacing scale.
4. **Bottom help section:** Calm, collapsed/subtle helper links or short guidance.

---

## 6. Signature Component Patterns (`app/components/ui.tsx` + `theme.css`)
- **`ScoreGauge` (inline SVG):** Crisp circular ring (no external library), large centered score (`tabular-nums`), short band label (`Good` / `Needs work` / `Poor`), and a small *"What is this?"* link/hint. Uses score-band semantic tokens only.
- **`StatTile`:** Large clear number, small muted label beneath, optional short hint.
- **Hero "Next best step" card (Home):** Calm neutral elevated card with subtle left accent border (no heavy green tint wash), concise heading, one-line explanation, ONE primary button.
- **`IssueRow`:** Severity Polaris icon + plain title + one-line *Why it matters* + ONE right-aligned button. Compact, scannable, aligned.
- **Tabs, chips & badges:** Unified height (`30px` tabs/chips, `22px` badges), unified pill/sm radius, unified hover & `:focus-visible` states.
- **`EmptyState`:** Small Polaris icon, plain one-line explanation, optional one clear button. Zero clip-art.
- **`SkeletonLines`:** Subtle neutral shimmer/pulse (respects `prefers-reduced-motion`).

---

## 7. Before → After Summary Per Screen

| Screen | Before | After |
|---|---|---|
| **Global Theme** | Inline hex colors scattered across JSX files; light-mode only. | Single `app/styles/theme.css` with `--ciq-*` tokens supporting light & dark mode + reduced motion. |
| **Home** | Green-tinted box, 6 uneven metric cards, raw table styling. | Calm hero **Next best step** card + circular `ScoreGauge` + 4 balanced `StatTile`s + clean recent activity card. |
| **Products and Issues** | Raw inline button/input styles, inconsistent chip heights. | Consistent `ciq-chip` / `ciq-tab` styling, `ScoreGauge` or compact score pill, clean hover rows, crisp `EmptyState`. |
| **Product Detail** | Large flat cards with inline colors; score shown as plain text. | Circular `ScoreGauge` summary strip + compact `IssueRow` cards grouped by severity + calm sticky-feeling Prev/Next header. |
| **AI Suggestions** | Hardcoded hex colors in tabs/cards/stepper/modal. | Token-driven stepper, unified tabs, clean side-by-side comparison cards, consistent `ConfirmModal` & `EmptyState`. |
| **Bulk Optimization** | Heavy scrolling borders, inline colors, plain checkboxes. | Two crisp numbered step cards with subtle dividers, token-driven pagination, unified `ConfirmModal` & `EmptyState`. |
| **Reports** | 11 uneven metric boxes + green chart line. | Clean 4-column summary strip + accent/neutral SVG trend chart (single accent color, zero rainbow) + crisp history cards. |
| **Settings** | Raw inline-styled buttons & bright yellow banner. | Calm structured cards, semantic warning callout for **`Test mode: billing is not live`**, refined plan grid with clear hierarchy. |

---

## Implementation Order (Stopping After Each Group)
- **Group 1:** `app/styles/theme.css`, `app/root.tsx` link, shared components in `app/components/ui.tsx` & `SuggestionStatusBadge.tsx` (`ScoreGauge`, `StatTile`, `EmptyState`, `IssueRow`, unified chips/tabs/badges/modal/skeleton).
- **Group 2:** `Home` (`app._index.tsx`) and `Products and Issues` (`app.products._index.tsx`).
- **Group 3:** `Product Detail` (`app.products.$id.tsx`) and `AI Suggestions` (`app.suggestions.tsx`).
- **Group 4:** `Bulk Optimization` (`app.bulk.tsx`), `Reports` (`app.reports.tsx`), `Settings` (`app.settings.tsx`), and visual checklist in `docs/UI_TEST_CHECKLIST.md`.
