# CatalogIQ — Development Notes

Record technical decisions, defaults chosen, workarounds, and root causes/fixes here.

---

## Phase 1 Notes (2026-12-23)

- **Template scaffolding approach:** Because the workspace already contained `.agent/`, `docs/`, `PROJECT_PROGRESS.md`, `DEVELOPMENT_NOTES.md`, and `.gitignore`, we cloned `https://github.com/Shopify/shopify-app-template-react-router.git` (`--depth 1`) into a temporary folder, copied only the needed template files into the workspace, and removed the temporary folder. No existing files were overwritten.
- **API version:** Kept the template's current stable Admin API version `ApiVersion.October26` (`2026-10`).
- **UI approach:** The current official template uses Shopify Polaris web components (`<s-page>`, `<s-section>`, `<s-paragraph>`, `<s-app-nav>`, `<s-link>`) via `@shopify/polaris-types` (`^2.0.0`) and `@shopify/shopify-app-react-router`.
- **Scopes:** Configured `read_products,write_products` in `shopify.app.toml` — minimum required for reading/auditing product catalogs and writing merchant-approved updates. No customer or order scopes requested.
- **Windows PowerShell note:** Default ExecutionPolicy is `Undefined`, which blocks `npm.ps1` and `shopify.ps1`. Use `npm.cmd` and `shopify.cmd` (or adjust `CurrentUser` execution policy manually).
- **Database note:** Template ships with SQLite `Session` table in `prisma/schema.prisma`. Per the phase plan, Phase 2 migrates Prisma to PostgreSQL using `DATABASE_URL` and adds all CatalogIQ models.
- **Pending external items:**
  - `docs/CatalogIQ_Complete_Project_Blueprint.docx` is not yet placed in `docs/`.
  - Shopify Partner account linking and development store install (`shopify.cmd auth login`, `npm.cmd run config:link`, `npm.cmd run dev`) must be completed interactively by the user.
- **TypeScript fix (`s-app-nav`):** `@shopify/polaris-types@2.0.0` does not declare `s-app-nav` on `JSX.IntrinsicElements` even though the official React Router template uses it in `app/routes/app.tsx`. Added a minimal declaration in `app/globals.d.ts` so `typecheck` passes with strict typing.

## Phase 2 Notes (2026-12-23)

- **PostgreSQL migration:** Switched `prisma/schema.prisma` datasource from SQLite (`file:dev.sqlite`) to PostgreSQL (`env("DATABASE_URL")`). Removed the old SQLite migration and created/applied PostgreSQL migration `20261223122022_init_postgresql`.
- **Schema design:** Added all 13 CatalogIQ models (`Shop`, `Product`, `ProductVariant`, `ProductImage`, `AuditScan`, `AuditIssue`, `AiSuggestion`, `ApprovalRecord`, `UpdateHistory`, `AttributeRule`, `UsageRecord`, `Subscription`, `BackgroundJob`) plus `Session` for Shopify session storage. Added enums for `IssueType`, `IssueStatus`, `SuggestionStatus`, `EvidenceStatus`, `ApprovalDecision`, `UpdateStatus`, `ScanStatus`, `JobStatus`, `JobType`, `UsageType`, and `SubscriptionStatus`.
- **Default rules seed:** Added `prisma/seed.mjs` (runs cleanly via `node prisma/seed.mjs` without needing `tsx`). Uses deterministic `id` keys for idempotent seeding of 20 system default rules (common, variant, apparel).
- **Auth & isolation:** Added `app/services/auth.server.ts` (`upsertShop`, `requireShop`, `markShopUninstalled`) and `app/services/shop-repository.server.ts` (`createShopRepository(shopId)`). Every merchant-owned query requires a bound `shopId`; request params/body are never trusted.
- **Compliance webhooks:** Restored `scopes = "read_products,write_products"` in `shopify.app.toml` (which had been cleared by `config:link`) and registered stub handlers for `customers/data_request`, `customers/redact`, and `shop/redact` with HMAC verification. Full deletion/compliance behavior will be completed in Phase 10.
- **API version note:** `shopify.app.toml` updated by Shopify CLI `config:link` had set `webhooks.api_version = "2027-01"`. Aligned before Phase 3 below.
- **Sandbox note:** Local PostgreSQL (`localhost:5432`) is reachable outside the sandbox (`BypassSandbox: true`), which we used only for `prisma migrate dev`, `prisma db seed`, and `npm.cmd test`.

## Phase 3 Prep — API Version Alignment (2026-12-23)

- **Verified against official Shopify docs (`shopify.dev`):**
  - Current **latest stable** Admin API version (as of Dec 23, 2026): **`2026-10`** (`ApiVersion.October26`), released October 1, 2026 and supported until at least October 1, 2027.
  - `2027-01` is currently a **release candidate** (becomes stable on January 1, 2027), so we do NOT use it yet for production stability.
- **Decision:** Standardized on **`2026-10`** (`ApiVersion.October26`) across all three configuration files:
  - `app/shopify.server.ts`: `ApiVersion.October26` (confirmed)
  - `.graphqlrc.ts`: `ApiVersion.October26` (confirmed)
  - `shopify.app.toml`: updated `[webhooks].api_version` from `"2027-01"` to `"2026-10"`

## Phase 3 Notes (2026-12-28)

- **GraphQL `2026-10` product fields:** Verified via `shopify.dev` that `category { id name fullName }` (`TaxonomyCategory`) replaces deprecated `productCategory`. Images use `media(first: 20)` with inline fragment `... on MediaImage { id alt image { url } }`. Variants include `selectedOptions { name value }`.
- **Pagination vs Bulk Operations:** `BULK_IMPORT_THRESHOLD = 250`. Stores with ≤250 products use cursor-based `fetchAllProductsPaginated`; larger stores use `bulkOperationRunQuery` (`fetchAllProductsBulk`) with polling and JSONL parsing (`parseBulkProductsJsonl`).
- **Deleted products strategy:** Soft-delete (`deletedAt = new Date()`) on both `products/delete` webhooks and full clean sync reconciliation so historical `AuditIssue` and `UpdateHistory` records stay intact.
- **Queue fallback:** `app/services/queue.server.ts` defines a `JobQueue` interface. Because Redis is not configured yet, `getJobQueue()` uses `InProcessJobQueue` (executes asynchronously via `setImmediate` so HTTP requests never block) and logs a clear warning that jobs will not survive restarts. Setting `REDIS_URL` and `QUEUE_MODE=bullmq` prepares the swap to BullMQ.
- **Worker script:** Added `jobs/worker.ts` and `"worker": "node --experimental-strip-types jobs/worker.ts"` in `package.json`.
- **Job payload security:** Job payloads contain ONLY `{ jobId, shopId, type, options }` — never Shopify access tokens. The worker retrieves the Admin client server-side via `unauthenticated.admin(shop.shopDomain)`.
- **Test data:** Added `docs/test-products.csv` (25 fashion products: 11 complete, 14 deliberately flawed) and `docs/test-products-expected-issues.md` for Phase 4 verification.
- **Local dev tunnel workaround (`trycloudflare.com` DNS issue):** On this network, Cloudflare Quick Tunnel domains (`*.trycloudflare.com`) failed DNS resolution even against `1.1.1.1` and `8.8.8.8`. Added git-ignored `shopify.app.local.toml` (omits webhook subscriptions because Shopify rejects `https://localhost` webhook URIs). Run `npx.cmd shopify app dev --use-localhost -c local` to open CatalogIQ inside Shopify Admin over local HTTPS (note: use `shopify.app.toml` + `--tunnel-url https://<your-ngrok-url>:3000` when testing live webhooks).

## Phase 4 Notes (2026-12-30)

- **Zero AI calls:** All 20 rules in `app/rules/common/` (15 rules including variants) and `app/rules/apparel/` (5 rules) are pure deterministic functions with no DB or network calls.
- **Category scoping:** `isApparelProduct` guards `SIZE_MISSING`, `COLOR_MISSING`, and `MATERIAL_MISSING`; `isGarmentProduct` guards `FIT_MISSING` and `PATTERN_MISSING` so footwear/accessories/non-apparel items are not unfairly penalized.
- **Scoring formula:** Documented in `docs/SCORING.md` — weighted passed checks divided by weighted applicable checks × 100 (1 decimal place); catalog score is the arithmetic mean of product scores. No ranking or sales claims anywhere.
- **Re-scan resolution:** On re-scan, previously `OPEN` issues whose rules now pass are updated to `status = "RESOLVED"` with `resolvedAt` timestamp, preserving full audit history without creating duplicate open issues.
- **Background job:** Added `jobs/audit.job.ts` (`CATALOG_AUDIT`) using the Phase 3 `JobQueue` interface and registered it in `jobs/worker.ts`.

## Phase 5 Notes (2026-12-30)

- **Navigation:** Added full embedded `<s-app-nav>` links in `app/routes/app.tsx` (`Dashboard`, `Products / Audit`, `AI Suggestions`, `Bulk Optimization`, `Reports`, `Settings`). Routes for Phases 6–9 render clean Coming soon empty states and still require `requireShop(request)`.
- **No fake numbers:** All Dashboard metrics are queried strictly from PostgreSQL scoped by `shopId` via `app/services/dashboard.server.ts`. Empty states display when 0 products/scans exist.
- **First-run onboarding:** Shown only when `!shop.onboardingCompleted && totalProducts === 0 && scanHistory.length === 0`. Clicking **Start first scan** persists `catalogType` (default `fashion`), marks `onboardingCompleted = true`, and enqueues the product import job.
- **Manual UI checklist:** Added `docs/UI_TEST_CHECKLIST.md` for verifying all screens inside Shopify Admin.

## Phase 6 Notes (2026-12-30)

- **Zero Shopify writes:** `ai-enrichment.server.ts`, `ai-prompt.server.ts`, and `ai-provider.server.ts` never import or call Shopify Admin write mutations (enforced by static test in `app/__tests__/ai-enrichment.test.ts`).
- **Provider abstraction:** `AIProvider` interface in `app/services/ai-provider.server.ts` with `GeminiProvider` (REST API, timeout via `AbortController`, exponential backoff on 429/5xx, token-limit handling) and `MockAIProvider` for deterministic tests. Selected via `AI_PROVIDER` and `AI_MODEL` env vars.
- **Strict validation & repair:** All AI output passes `stripCodeFences` + strict Zod schema (`AiEnrichmentOutputSchema`). Invalid JSON/schema triggers exactly ONE repair retry (`buildRepairPrompt`), after which malformed output is safely rejected and never saved or shown.
- **Evidence & unsupported-claim guard:** Non-null attributes must cite a valid evidence source. Post-check (`detectUnsupportedClaims`) flags unknown materials, percentages, certifications, or measurements and sets `evidenceStatus = "NEEDS_CONFIRMATION"`.
- **Usage tracking:** Writes `UsageRecord` rows (`AI_REQUEST`, `AI_FIELDS_GENERATED`, `AI_TOKENS`) and runs through `checkAiUsageAllowance` hook (Phase 9 enforces plan limits).
- **Prompt docs:** Exact prompt templates documented in `docs/AI_PROMPTS.md`.
- **Gemini model update (2026-12-30):** Google retired `gemini-2.5-flash` for new users (HTTP 404). Updated default model in `.env`, `.env.example`, and `app/services/ai-provider.server.ts` to `gemini-3.5-flash-lite`. Also added sanitized provider error messages in `GeminiProvider` and surfaced AI job errors directly on `app/routes/app.products.$id.tsx`.

## Phase 7 Notes (2026-12-30)

- **Explicit state machine:** `app/services/approval.server.ts` enforces `PENDING -> APPROVED | EDITED_APPROVED | REJECTED` inside a Prisma transaction. Invalid transitions (e.g., from `REJECTED` or `APPLIED`) are rejected on the server with `ApprovalTransitionError`.
- **Edited value precedence:** `getFinalApprovedValue()` always returns `ApprovalRecord.editedValue` for `EDITED_APPROVED` suggestions and `null` for any non-approved status so Phase 8 cannot accidentally apply rejected or unreviewed suggestions.
- **No Shopify writes yet:** Approving suggestions updates only PostgreSQL (`AiSuggestion` and `ApprovalRecord`). Actual Shopify writes start in Phase 8.

## Phase 8 Notes (2026-12-30)

- **Field-specific Shopify Admin GraphQL `2026-10` mutation mapping:**
  - `title` → `productUpdate(input: { id, title })`
  - `description` → `productUpdate(input: { id, descriptionHtml })` (wrapped in `<p>...</p>` if plain text)
  - `highlights` → `productUpdate(input: { id, descriptionHtml })` (appends escaped `<ul><li>...</li></ul>` to existing HTML)
  - `tags` → `productUpdate(input: { id, tags })` (comma-split, deduplicated `string[]`)
  - `seoTitle` / `seoDescription` → `productUpdate(input: { id, seo: { title, description } })` (preserves sibling SEO field)
  - `color`, `material`, `fit`, `pattern` → `metafieldsSet(metafields: [{ ownerId, namespace: "custom", key, type: "single_line_text_field", value }])`
- **Safety order:** Before every write, re-checks `APPROVED` / `EDITED_APPROVED` status (skipping `APPLIED` idempotently), verifies `shopId`, validates final value (edited wins), fetches live Shopify `previousValue`, writes via throttle-aware `executeShopifyGraphQL`, saves `UpdateHistory`, reconciles local product copy, and recalculates `healthScore`.
- **Manual test script:** `docs/MANUAL_TEST_PHASE8.md` covers single-product apply first, then bulk update on the dev store.

## Phase 9 Notes (2026-12-30)

- **Reports:** `app/services/reporting.server.ts` computes every metric strictly from stored PostgreSQL rows (`AuditScan`, `AuditIssue`, `AiSuggestion`, `UpdateHistory`). No ranking/sales promises anywhere. Score trend chart uses clean inline SVG (zero extra chart bundle bloat).
- **Plans & pricing hypotheses:** Configurable constants in `app/services/billing.server.ts` (`CATALOGIQ_PLANS`: `FREE` \$0/50 products/25 AI reqs, `STARTER` \$19/500/300, `GROWTH` \$49/2,500/1,500, `BUSINESS` \$99/10,000/5,000). Dev-store test mode updates `Subscription` and `Shop.plan`; production should wire Shopify Billing API / Managed Pricing before live launch.
- **Server-side enforcement:** `assertAiRequestLimit` is enforced directly inside `ai-enrichment.server.ts` (`checkAiUsageAllowance`), so direct calls to routes, actions, or jobs cannot bypass plan limits. `assertProductLimit` is exported and tested for scan/import limit checks.

## Phase 10 Notes (2026-12-30)

- **Privacy compliance finalized:** `app/services/privacy.server.ts` implements `redactShopData()` (deletes all shop data + sessions transactionally via cascade on `Shop`) and anonymized compliance handlers for `customers/data_request` and `customers/redact` (zero customer PII stored in MVP).
- **Observability:** Added structured JSON logger (`app/services/logger.server.ts`) that redacts sensitive keys (`accessToken`, `apiKey`, `ai_provider_api_key`, etc.) and `GET /health` (`app/routes/health.tsx`) checking PostgreSQL connectivity and queue mode.
- **Scale & launch docs:** Added 2,100-product JSONL + audit scale test (`app/__tests__/scale-and-privacy.test.ts`), `docs/SECURITY_REVIEW.md`, `docs/DEPLOYMENT.md`, and `docs/APP_STORE_CHECKLIST.md`.
- **In-app help:** Added Help, Support & FAQ section to `app/routes/app.settings.tsx`.
- **Pre-production note:** No deployment was executed (awaits user approval, managed Redis/BullMQ, and Shopify Billing API/Managed Pricing activation).
