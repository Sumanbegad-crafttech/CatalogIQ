# CatalogIQ — Shopify App Store Submission Checklist

> Status reflects MVP state at end of Phase 10. All `PENDING` items must be completed before submitting for Shopify App Review. Subject to Shopify's approval process.

## Technical & Compliance Requirements
- [x] Embedded app using App Bridge & Polaris web components (`@shopify/shopify-app-react-router`)
- [x] Admin GraphQL API `2026-10` (no legacy REST calls)
- [x] Minimum necessary OAuth scopes (`read_products,write_products`)
- [x] HMAC signature verification on all webhooks (`authenticate.webhook`)
- [x] Mandatory compliance webhooks implemented (`customers/data_request`, `customers/redact`, `shop/redact`)
- [x] Uninstall handler (`app/uninstalled`) deactivates shop and removes sessions
- [x] PostgreSQL + strict `shopId` tenant isolation verified by integration tests
- [x] Health check endpoint (`/health`) for uptime monitoring
- [ ] Managed HTTPS production hosting with persistent PostgreSQL & Redis/BullMQ
- [ ] Shopify Billing API / Managed Pricing enabled (replacing Phase 9 dev/test-mode switcher)

## App Listing & Merchant Trust
- [x] Clear tagline (*Make Every Product Store-Ready*) and accurate MVP scope (no ranking/sales guarantees)
- [ ] Public **Privacy Policy** URL published and linked in Partner Dashboard
- [ ] Public **Support Email / Contact** page published
- [ ] High-resolution app icon (1200×1200 PNG) and desktop screenshots captured
- [ ] Demo screencast video showing end-to-end flow (Install → Sync → Audit → AI Draft → Approve → Apply → Report)
- [ ] App Review instructions & test credentials prepared in Partner Dashboard
- [ ] Pilot validation with 5–10 fashion merchants completed (Blueprint Phase 0)
