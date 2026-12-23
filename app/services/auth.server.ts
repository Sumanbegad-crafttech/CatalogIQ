import type { Shop } from "@prisma/client";
import db from "../db.server";
import { authenticate } from "../shopify.server";

export class UnauthorizedShopError extends Error {
  readonly status = 401;
  constructor(message = "Unauthorized: valid Shopify shop session required.") {
    super(message);
    this.name = "UnauthorizedShopError";
  }
}

/**
 * Upserts a Shop record for the given authenticated Shopify domain.
 * Calling this on install/auth reactivates previously uninstalled shops cleanly.
 */
export async function upsertShop(shopDomain: string): Promise<Shop> {
  const normalized = shopDomain.trim().toLowerCase();
  if (!normalized) {
    throw new UnauthorizedShopError("Missing authenticated shop domain.");
  }

  return db.shop.upsert({
    where: { shopDomain: normalized },
    update: {
      isActive: true,
      uninstalledAt: null,
    },
    create: {
      shopDomain: normalized,
      isActive: true,
      installedAt: new Date(),
    },
  });
}

/**
 * Verifies the Shopify Admin session for the incoming request and returns
 * the authenticated Shop row from PostgreSQL.
 *
 * SECURITY:
 * - Never reads `shop` or `shopId` from URL query params, route params, or request body.
 * - Always derives the shop domain strictly from `authenticate.admin(request)`.
 */
export async function requireShop(request: Request) {
  const auth = await authenticate.admin(request);
  const shopDomain = auth.session?.shop;

  if (!shopDomain) {
    throw new UnauthorizedShopError();
  }

  const shop = await upsertShop(shopDomain);
  return { shop, admin: auth.admin, session: auth.session };
}

/**
 * Marks a shop as uninstalled (soft deactivation).
 * Full data deletion/anonymization per Shopify policy is finalized in Phase 10.
 */
export async function markShopUninstalled(shopDomain: string): Promise<void> {
  const normalized = shopDomain.trim().toLowerCase();
  if (!normalized) return;

  await db.shop.updateMany({
    where: { shopDomain: normalized },
    data: {
      isActive: false,
      uninstalledAt: new Date(),
    },
  });
}
