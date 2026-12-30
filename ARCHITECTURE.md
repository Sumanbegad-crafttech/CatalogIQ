# CatalogIQ — Architecture (v2 — Phase 2 Database & Auth Foundation)

## Overview
CatalogIQ is an embedded Shopify Admin application built on the official Shopify React Router app template (`shopify-app-template-react-router`) with TypeScript, Polaris web components, App Bridge, the Shopify Admin GraphQL API, and PostgreSQL via Prisma ORM.

```text
Shopify Admin (Merchant Browser)
  └── Embedded App (App Bridge + Polaris Web Components)
        └── React Router App Server (Node.js)
              ├── requireShop(request) → Verified Session → Shop upsert
              ├── createShopRepository(shopId) → Strict tenant-scoped Prisma access
              ├── Webhooks (HMAC verified via authenticate.webhook)
              │     ├── app/uninstalled (soft deactivate shop)
              │     ├── app/scopes_update
              │     └── Compliance stubs: customers/data_request, customers/redact, shop/redact
              └── PostgreSQL (Prisma ORM)
                    └── Phase 3 (Active):
                          ├── shopify.server.ts (Admin GraphQL 2026-10, pagination, bulk op, throttle retry)
                          ├── product-sync.server.ts (transactional upserts, soft-delete)
                          ├── queue.server.ts (JobQueue interface; in-process dev fallback)
                          ├── jobs/product-import.job.ts (idempotent BackgroundJob runner)
                          └── Product webhooks: products/create, products/update, products/delete
                    └── Phase 4 (Active):
                          ├── app/rules/ (20 pure deterministic rules: common, variants, apparel)
                          ├── scoring.server.ts (weighted product & catalog scores — docs/SCORING.md)
                          ├── audit.server.ts (shop-scoped AuditScan runner, resolves fixed issues)
                          └── jobs/audit.job.ts (CATALOG_AUDIT background job)
                    └── Phase 5 (Active):
                          ├── dashboard.server.ts (real DB metrics, filtered products, Admin URL helper)
                          ├── app._index.tsx (onboarding, health overview, live job progress, scan history)
                          ├── app.products._index.tsx (search, filters, severity badges, pagination)
                          ├── app.products.$id.tsx (detail view, Rule badges, resolved history, Admin link)
                          └── Coming soon routes: /app/suggestions, /app/bulk, /app/reports, /app/settings
                    └── Phase 6 (Active):
                          ├── ai-enrichment.schema.ts (strict Zod output schemas with evidence)
                          ├── ai-provider.server.ts (AIProvider interface, GeminiProvider, MockAIProvider)
                          ├── ai-prompt.server.ts (system/repair prompt builder, unsupported-claim post-check)
                          ├── ai-enrichment.server.ts (PENDING suggestions, usage records — NO Shopify writes)
                          └── jobs/ai-enrichment.job.ts (AI_ENRICHMENT batch job)
                    └── Phase 7 (Active):
                          ├── approval.server.ts (explicit PENDING -> APPROVED | EDITED_APPROVED | REJECTED state machine)
                          └── app.suggestions.tsx (side-by-side review, inline editor, diff summary, bulk approve/reject)
                    └── Phase 8 (Active):
                          ├── product-update.server.ts (field-specific 2026-10 mutations, UpdateHistory, idempotency, score recalc)
                          ├── jobs/bulk-update.job.ts (BULK_UPDATE batch job with per-item partial failure reporting)
                          └── app.bulk.tsx (batch enrich + apply approved changes + recent update results)
                    └── Phase 9 (Active):
                          ├── reporting.server.ts (metrics, score trend, scan/update history from DB)
                          ├── billing.server.ts (configurable plans, UsageRecord totals, server-enforced limits)
                          ├── app.reports.tsx (summary metrics, SVG score trend chart, histories)
                          └── app.settings.tsx (store/sync status, rules config, usage, plan switcher)
                    └── Phase 10 (Complete — MVP Launch Prep):
                          ├── logger.server.ts (structured JSON logs with secret redaction)
                          ├── privacy.server.ts (shop/redact cascade delete, customer compliance handlers)
                          ├── health.tsx (GET /health uptime probe)
                          └── docs/SECURITY_REVIEW.md, docs/DEPLOYMENT.md, docs/APP_STORE_CHECKLIST.md
```

## Data Model (PostgreSQL — `prisma/schema.prisma`)

```mermaid
erDiagram
    Shop ||--o{ Product : owns
    Shop ||--o{ ProductVariant : owns
    Shop ||--o{ ProductImage : owns
    Shop ||--o{ AuditScan : runs
    Shop ||--o{ AuditIssue : owns
    Shop ||--o{ AiSuggestion : owns
    Shop ||--o{ ApprovalRecord : owns
    Shop ||--o{ UpdateHistory : owns
    Shop ||--o{ AttributeRule : customizes
    Shop ||--o{ UsageRecord : tracks
    Shop ||--o| Subscription : has
    Shop ||--o{ BackgroundJob : schedules

    Product ||--o{ ProductVariant : has
    Product ||--o{ ProductImage : has
    Product ||--o{ AuditIssue : flagged_with
    Product ||--o{ AiSuggestion : receives
    Product ||--o{ UpdateHistory : logs

    AuditScan ||--o{ AuditIssue : produces
    AiSuggestion ||--o{ ApprovalRecord : decided_by
    AiSuggestion ||--o{ UpdateHistory : applied_as
```

### Tenant Isolation Rules
- Every merchant-owned table carries `shopId` with foreign key cascade to `Shop`.
- `Product` enforces `@@unique([shopId, shopifyProductId])`.
- `requireShop(request)` always derives the shop domain from the verified Shopify session — never from query params, route params, or request bodies.
- `createShopRepository(shopId)` binds `shopId` on creation and scopes every read, update, and delete query.

### Shopify Session Storage
- `Session` table is stored in PostgreSQL via `@shopify/shopify-app-session-storage-prisma`.

## Security Principles
- All secrets live in `.env` (git-ignored) and are read only on the server.
- Minimum OAuth scopes: `read_products,write_products` (no customer/order scopes).
- All `/app/*` routes call `requireShop(request)`.
- All webhooks verify Shopify HMAC signatures via `authenticate.webhook(request)`.
