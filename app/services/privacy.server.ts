import type { PrismaClient } from "@prisma/client";
import defaultDb from "../db.server";
import { logEvent } from "./logger.server";

/**
 * Deletes all merchant data and Shopify sessions associated with a shop domain.
 * Called by the mandatory `shop/redact` compliance webhook (48h after uninstall).
 *
 * All child tables cascade-delete from `Shop`, and `Session` rows are removed explicitly.
 */
export async function redactShopData(
  shopDomain: string,
  db: PrismaClient = defaultDb,
): Promise<{ deletedSessions: number; deletedShops: number }> {
  const normalized = shopDomain.trim().toLowerCase();
  if (!normalized) {
    return { deletedSessions: 0, deletedShops: 0 };
  }

  const [sessionResult, shopResult] = await db.$transaction([
    db.session.deleteMany({ where: { shop: normalized } }),
    db.shop.deleteMany({ where: { shopDomain: normalized } }),
  ]);

  logEvent("info", "privacy.shop_redact.completed", {
    shop: normalized,
    deletedSessions: sessionResult.count,
    deletedShops: shopResult.count,
  });

  return {
    deletedSessions: sessionResult.count,
    deletedShops: shopResult.count,
  };
}

/**
 * Mandatory `customers/data_request` compliance handler.
 * CatalogIQ MVP stores only product/catalog metadata and zero customer personal data.
 */
export async function handleCustomerDataRequest(
  shopDomain: string,
): Promise<{ storedCustomerPii: false }> {
  logEvent("info", "privacy.customers_data_request.received", {
    shop: shopDomain.trim().toLowerCase(),
    storedCustomerPii: false,
  });
  return { storedCustomerPii: false };
}

/**
 * Mandatory `customers/redact` compliance handler.
 * CatalogIQ MVP stores only product/catalog metadata and zero customer personal data.
 */
export async function handleCustomerRedact(
  shopDomain: string,
): Promise<{ redactedCustomerPii: false }> {
  logEvent("info", "privacy.customers_redact.received", {
    shop: shopDomain.trim().toLowerCase(),
    redactedCustomerPii: false,
  });
  return { redactedCustomerPii: false };
}
