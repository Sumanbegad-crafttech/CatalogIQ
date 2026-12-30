# CatalogIQ — Production Deployment Guide

> **Note:** Do NOT deploy until you have explicitly reviewed `docs/SECURITY_REVIEW.md`, wired Shopify Billing API/Managed Pricing, and enabled managed Redis/BullMQ.

## 1. Recommended Architecture
- **App hosting:** Railway / Fly.io / Render (Node.js `>=22.20.0`, HTTPS enabled by default).
- **Database:** Managed PostgreSQL (Neon, Supabase, or host-managed Postgres) with automated daily backups.
- **Queue / Cache:** Managed Redis (Upstash or host-managed Redis) for persistent BullMQ jobs.
- **Health probe:** Configure uptime checks against `GET /health` (expects HTTP `200`, `{ "status": "ok" }`).

## 2. Required Production Environment Variables
Set these in your hosting dashboard (never commit `.env`):
```env
NODE_ENV=production
SHOPIFY_API_KEY=<from Partner Dashboard>
SHOPIFY_API_SECRET=<from Partner Dashboard>
SHOPIFY_APP_URL=https://catalogiq.your-domain.com
SCOPES=read_products,write_products
DATABASE_URL=postgresql://...
REDIS_URL=rediss://...
QUEUE_MODE=bullmq
AI_PROVIDER=gemini
AI_MODEL=gemini-3.5-flash-lite
AI_PROVIDER_API_KEY=<your production key>
```

## 3. Build, Migrate & Deploy Steps
1. Provision managed PostgreSQL and Redis.
2. Push Docker image or connect GitHub repository (`main` branch).
3. Run database migrations during release phase:
   ```bash
   npx prisma migrate deploy
   node prisma/seed.mjs
   ```
4. Build and start the web server:
   ```bash
   npm run build
   npm run start
   ```
5. Start the background worker service separately:
   ```bash
   npm run worker
   ```
6. Update `shopify.app.toml` with your production `application_url` and `redirect_urls`, then deploy app config & webhook subscriptions:
   ```bash
   npx shopify app deploy
   ```
7. Verify `GET https://catalogiq.your-domain.com/health` returns `200 OK`.

## 4. Rollback Plan
1. Keep the previous Docker image / release commit tagged.
2. Roll back the web + worker deployment to the previous healthy release.
3. For additive DB migrations, code rollback works without dropping columns; restore from managed Postgres snapshot only if a destructive migration caused issues.
