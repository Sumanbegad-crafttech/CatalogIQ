# CatalogIQ — Project Progress

> Source of truth: `docs/CatalogIQ_Complete_Project_Blueprint.docx` (Section 18)  
> Tagline: *Make Every Product Store-Ready*

## Setup (Prompt 0)
- [x] Save master rules to `.agent/rules/catalogiq-rules.md` and `docs/RULES.md`
- [x] Inspect machine and workspace environment
- [x] Verify official Shopify CLI / React Router template requirements
- [x] Create `PROJECT_PROGRESS.md` and `DEVELOPMENT_NOTES.md`
- [x] Place `docs/CatalogIQ_Complete_Project_Blueprint.docx` in the workspace and read it completely

## Phase Checklist (Blueprint Section 18)

- [x] **Phase 1 — Development environment and Shopify app setup**
  - Running embedded Shopify app skeleton using React Router template + TypeScript, linked in `shopify.app.toml`
- [x] **Phase 2 — Database and authentication foundation**
  - PostgreSQL + Prisma schema, strict `shopId` scoping, session storage, privacy webhook stubs, isolation tests
- [x] **Phase 3 — Shopify product import and synchronization**
  - Test products CSV, GraphQL paginated + bulk import, queue interface + in-process fallback, product webhooks, idempotent sync, minimal Sync UI
- [x] **Phase 4 — Audit and scoring engine**
  - Pure deterministic rules (common, variants, apparel), scoring engine, `docs/SCORING.md`, audit job & unit/integration tests
- [x] **Phase 5 — Dashboard and audit UI**
  - Embedded Polaris navigation, onboarding, dashboard, products/audit filters, product detail, scan progress/history, `docs/UI_TEST_CHECKLIST.md`
- [x] **Phase 6 — AI enrichment service**
  - Provider abstraction, Zod schemas, prompt builder, unsupported-claim flagging, `PENDING` suggestions, usage tracking, `docs/AI_PROMPTS.md`
- [x] **Phase 7 — Review and approval UI**
  - Explicit state machine (`approval.server.ts`), side-by-side review, approve / edit & approve / reject, bulk actions
- [x] **Phase 8 — Shopify update service and bulk optimization**
  - Field-specific Admin GraphQL `2026-10` mutations, history/idempotency, single-product apply, bulk optimization job, `docs/MANUAL_TEST_PHASE8.md`
- [x] **Phase 9 — Reports, usage, and billing**
  - Reporting metrics & SVG trend chart, server-enforced plan limits, configurable billing plans (test mode), Settings page
- [x] **Phase 10 — Testing, security, and launch preparation**
  - Scale test (2,100 products), `docs/SECURITY_REVIEW.md`, privacy webhooks finalized, `/health`, structured logger, `docs/DEPLOYMENT.md`, `docs/APP_STORE_CHECKLIST.md`

## Post-MVP UI/UX Improvements
- [x] **AI Suggestions Tabbed Workflow Redesign**
  - Live-count tabs in URL (`pending`, `approved`, `applied`, `rejected`, `failed`), workflow stepper, confirmation dialog before apply, `REJECTED -> PENDING` restore, `APPROVED -> PENDING` move back, safe `APPLY_FAILED` retry, consistent status badges, pagination & product/field filters
- [x] **Full-App UX Polish & In-Place Issue Fix (Stages 1 & 2, Steps A & B)**
  - `docs/UX_AUDIT.md`, shared Polaris `ui.tsx` (Polaris icons, no emoji), plain navigation, dynamic Home Next Best Step + 3-step setup checklist, Products & Issues chips + debounced search + Group by issue type + Quick-Fix modal, Product Detail `#fix-panel` + **Fix all with AI** + Prev/Next product buttons, Bulk Optimization pagination + `ConfirmModal`, Reports & Settings polish (`"Test mode: billing is not live"`), global `:focus-visible` outlines
