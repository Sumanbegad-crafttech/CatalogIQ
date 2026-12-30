# CatalogIQ — Security Review (Phase 10)

> Scope: All routes, loaders, actions, background jobs, webhooks, AI services, and dependencies as of Phase 10.

## 1. Authentication & Tenant Isolation Audit

| Surface | Auth Mechanism | Shop Scoping | Status |
|---|---|---|---|
| `app/routes/app.tsx` | `requireShop(request)` | Derived strictly from verified Shopify session | PASS |
| `app/routes/app._index.tsx` | `requireShop(request)` | Scoped via `shop.id` | PASS |
| `app/routes/app.products._index.tsx` | `requireShop(request)` | Scoped via `shop.id` | PASS |
| `app/routes/app.products.$id.tsx` | `requireShop(request)` | `getProductDetailForShop(shop.id, productId)` (404 on mismatch) | PASS |
| `app/routes/app.suggestions.tsx` | `requireShop(request)` | Scoped via `shop.id` on list, review & apply | PASS |
| `app/routes/app.bulk.tsx` | `requireShop(request)` | Scoped via `shop.id` on queries & enqueued jobs | PASS |
| `app/routes/app.reports.tsx` | `requireShop(request)` | Scoped via `shop.id` | PASS |
| `app/routes/app.settings.tsx` | `requireShop(request)` | Scoped via `shop.id` | PASS |
| `app/routes/app.jobs.$id.tsx` | `requireShop(request)` | `createShopRepository(shop.id).backgroundJobs.findById` | PASS |
| `app/routes/health.tsx` | Public probe | Returns only `{ status, database, queueMode, timestamp }` (no merchant data/secrets) | PASS |
| All webhooks (`webhooks.*.tsx`) | `authenticate.webhook(request)` (HMAC) | Derived from verified Shopify webhook header | PASS |

## 2. Secrets & AI Safety Hygiene
- `.env`, `shopify.app.local.toml`, and `.shopify/` are git-ignored. Confirmed via `git ls-files` before pushing to GitHub (`Sumanbegad-crafttech/CatalogIQ`).
- `AI_PROVIDER_API_KEY` is read strictly in `app/services/ai-provider.server.ts` (server-only) and redacted from provider error responses and structured logs (`app/services/logger.server.ts`).
- Static unit test in `app/__tests__/ai-enrichment.test.ts` asserts that AI modules never import or call Shopify write mutations.
- All AI responses are validated with strict Zod schemas (`AiEnrichmentOutputSchema`); unsupported claims are flagged `NEEDS_CONFIRMATION`.
- Job payloads contain ONLY `{ jobId, shopId, type, options }` — never access tokens.

## 3. OAuth Scopes
- Minimum scopes configured in `shopify.app.toml`: `read_products,write_products`.
- Zero customer or order scopes requested.

## 4. Open Items / Pre-Production Hardening
- **Medium (production launch blocker):** Replace dev/test-mode plan switching in `app/services/billing.server.ts` with Shopify Billing API / Managed Pricing confirmation before charging live merchants.
- **Medium (production launch blocker):** Install & enable Redis + BullMQ (`QUEUE_MODE=bullmq`) so background jobs persist across server restarts and horizontal scaling.
- **Low / Tracked:** Template transitive dependency advisories reported by `npm audit` should be reviewed and upgraded prior to public App Store launch.
- **High-severity open findings:** **None (0)** in application code.
