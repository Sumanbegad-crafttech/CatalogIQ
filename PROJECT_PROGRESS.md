# CatalogIQ — Project Progress

> Source of truth: `docs/CatalogIQ_Complete_Project_Blueprint.docx` (Section 18)  
> Tagline: *Make Every Product Store-Ready*

## Setup (Prompt 0)
- [x] Save master rules to `.agent/rules/catalogiq-rules.md` and `docs/RULES.md`
- [x] Inspect machine and workspace environment
- [x] Verify official Shopify CLI / React Router template requirements
- [x] Create `PROJECT_PROGRESS.md` and `DEVELOPMENT_NOTES.md`
- [ ] Place `docs/CatalogIQ_Complete_Project_Blueprint.docx` in the workspace and read it completely

## Phase Checklist (Blueprint Section 18)

- [~] **Phase 1 — Development environment and Shopify app setup** *(scaffold & checks complete; pending Partner account link + dev store install)*
  - Running embedded Shopify app skeleton using React Router template + TypeScript, installed on dev store
- [ ] **Phase 2 — Database and authentication foundation**
  - PostgreSQL + Prisma schema, strict `shopId` scoping, session storage, privacy webhook stubs, isolation tests
- [ ] **Phase 3 — Shopify product import and synchronization**
  - Test products CSV, GraphQL paginated + bulk import, Redis/BullMQ worker, product webhooks, idempotent sync
- [ ] **Phase 4 — Audit and scoring engine**
  - Pure deterministic rules (common, variants, apparel), scoring engine, `docs/SCORING.md`, audit job & unit tests
- [ ] **Phase 5 — Dashboard and audit UI**
  - Embedded Polaris navigation, onboarding, dashboard, products/audit filters, product detail, scan progress/history
- [ ] **Phase 6 — AI enrichment service**
  - Provider abstraction, Zod schemas, prompt builder, unsupported-claim flagging, `PENDING` suggestions, usage tracking
- [ ] **Phase 7 — Review and approval UI**
  - Explicit state machine (`approval.server.ts`), side-by-side review, approve / edit & approve / reject, bulk actions
- [ ] **Phase 8 — Shopify update service and bulk optimization**
  - Field-specific Admin GraphQL mutations, history/idempotency, single-product apply, bulk optimization job
- [ ] **Phase 9 — Reports, usage, and billing**
  - Reporting metrics & trends, score snapshots, Shopify billing plans, server-side limit enforcement, settings page
- [ ] **Phase 10 — Testing, security, and launch preparation**
  - Test completion, `docs/SECURITY_REVIEW.md`, privacy webhooks, observability, `docs/DEPLOYMENT.md`, `docs/APP_STORE_CHECKLIST.md`
