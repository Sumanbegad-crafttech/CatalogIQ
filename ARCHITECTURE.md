# CatalogIQ — Architecture (v1 — Phase 1 Foundation)

## Overview
CatalogIQ is an embedded Shopify Admin application built on the official Shopify React Router app template (`shopify-app-template-react-router`) with TypeScript, Polaris web components, App Bridge, and the Shopify Admin GraphQL API (`2026-10`).

```text
Shopify Admin (Merchant Browser)
  └── Embedded App (App Bridge + Polaris Web Components)
        └── React Router App Server (Node.js)
              ├── Shopify Auth & Session Storage (@shopify/shopify-app-react-router + Prisma)
              ├── Admin GraphQL API (2026-10)
              └── [Upcoming Phases]
                    ├── Phase 2: PostgreSQL + strict shopId isolation
                    ├── Phase 3: Redis + BullMQ background jobs & product sync
                    ├── Phase 4: Deterministic audit & scoring engine
                    ├── Phase 6: Server-side AI provider abstraction
                    └── Phase 8: Field-specific Shopify product update service
```

## Current Structure (Phase 1)
- `app/shopify.server.ts` — Configures `shopifyApp()` with `ApiVersion.October26`, `PrismaSessionStorage`, `AppDistribution.AppStore`, and expiring offline access tokens.
- `app/db.server.ts` — Prisma client singleton.
- `app/root.tsx` — Root HTML shell loading Shopify fonts and React Router outlets.
- `app/routes/app.tsx` — Authenticated embedded layout wrapping `<AppProvider>` and `<s-app-nav>`.
- `app/routes/app._index.tsx` — Phase 1 CatalogIQ placeholder home page.
- `app/routes/auth.$.tsx` & `app/routes/auth.login/` — OAuth and login routes.
- `app/routes/webhooks.app.uninstalled.tsx` — Uninstall webhook handler.
- `app/routes/webhooks.app.scopes_update.tsx` — Scope update webhook handler.
- `shopify.app.toml` — App configuration (`scopes = "read_products,write_products"`, `api_version = "2026-10"`).
- `prisma/schema.prisma` — Template default `Session` model on SQLite (migrated to PostgreSQL in Phase 2).

## Security Principles
- All secrets live in `.env` (git-ignored) and are read only on the server.
- Minimum OAuth scopes: `read_products,write_products` (no customer/order scopes).
- Admin authentication required on all `/app/*` routes via `authenticate.admin(request)`.
