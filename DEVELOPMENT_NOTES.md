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
