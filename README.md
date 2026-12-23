# CatalogIQ

> **Make Every Product Store-Ready**

CatalogIQ is a public embedded Shopify app that audits, enriches, and optimizes product catalog data—built initially for fashion and apparel stores.

## MVP Scope (Six Modules)
1. Product Catalog Dashboard
2. Product Data Audit
3. AI Product Enrichment
4. Review and Approval
5. Bulk Product Optimization
6. Catalog Health Reports

## Prerequisites
- **Node.js** `>=22.20.0` (or `>=24.5.0` — matches template `engines` field)
- **npm** (on Windows PowerShell with default script policy, use `npm.cmd` and `shopify.cmd`)
- **Git**
- **Shopify CLI** (`@shopify/cli`)
- **Shopify Partner account** and a **development store**
- *(Phase 2)* **PostgreSQL** (`DATABASE_URL`)
- *(Phase 3)* **Redis** (`REDIS_URL`)
- *(Phase 6)* **AI provider API key** (`AI_PROVIDER_API_KEY`)

## Setup
1. Copy `.env.example` to `.env` (never commit `.env`).
2. Install dependencies:
   ```bash
   npm install
   ```
3. Generate Prisma client (Phase 1 uses the template's default Prisma setup; Phase 2 migrates to PostgreSQL):
   ```bash
   npx prisma generate
   ```
4. Link and run against your Shopify Partner account and development store:
   ```bash
   shopify auth login
   npm run config:link
   npm run dev
   ```

## Available Scripts
| Script | Purpose |
|---|---|
| `npm run dev` | Start Shopify CLI dev server & tunnel (`shopify app dev`) |
| `npm run build` | Build production React Router bundle |
| `npm run start` | Serve production build |
| `npm run typecheck` | Generate React Router types and run `tsc --noEmit` |
| `npm run lint` | Run ESLint |
| `npm run format` | Format source files with Prettier |
| `npm run format:check` | Check Prettier formatting |
| `npm test` | Run Vitest unit tests once |
| `npm run test:watch` | Run Vitest in watch mode |

## Access Scopes
Only the minimum scopes needed for the MVP are requested in `shopify.app.toml`:
- `read_products`: Import and audit product catalog data.
- `write_products`: Apply merchant-approved changes back to Shopify (never automatic).

No customer or order scopes are requested.

## Documentation
- `docs/RULES.md` / `.agent/rules/catalogiq-rules.md` — Non-negotiable engineering rules
- `PROJECT_PROGRESS.md` — Phase-by-phase checklist (Phases 1–10)
- `ARCHITECTURE.md` — System architecture (updated each phase)
- `DEVELOPMENT_NOTES.md` — Technical decisions, defaults, and troubleshooting notes
