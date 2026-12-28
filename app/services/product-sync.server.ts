import type { PrismaClient } from "@prisma/client";
import defaultDb from "../db.server";
import type { NormalizedShopifyProduct } from "./shopify.server";

/**
 * Strips basic HTML tags and collapses whitespace for deterministic text checks.
 */
export function htmlToPlainText(html: string | null | undefined): string {
  if (!html) return "";
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Upserts a single Shopify product along with its variants and images inside
 * a database transaction. Re-running on the same product is idempotent and
 * never creates duplicate rows.
 */
export async function upsertShopifyProduct(
  shopId: string,
  input: NormalizedShopifyProduct,
  db: PrismaClient = defaultDb,
) {
  if (!shopId) {
    throw new Error("upsertShopifyProduct requires a verified shopId.");
  }

  const now = new Date();
  const descriptionText = htmlToPlainText(input.descriptionHtml);

  return db.$transaction(async (tx) => {
    const product = await tx.product.upsert({
      where: {
        shopId_shopifyProductId: {
          shopId,
          shopifyProductId: input.shopifyProductId,
        },
      },
      update: {
        title: input.title,
        descriptionHtml: input.descriptionHtml,
        descriptionText: descriptionText || null,
        status: input.status,
        handle: input.handle,
        productType: input.productType,
        category: input.category,
        vendor: input.vendor,
        tags: input.tags,
        seoTitle: input.seoTitle,
        seoDescription: input.seoDescription,
        metafields: input.metafields as unknown as object,
        lastSyncedAt: now,
        deletedAt: null,
      },
      create: {
        shopId,
        shopifyProductId: input.shopifyProductId,
        title: input.title,
        descriptionHtml: input.descriptionHtml,
        descriptionText: descriptionText || null,
        status: input.status,
        handle: input.handle,
        productType: input.productType,
        category: input.category,
        vendor: input.vendor,
        tags: input.tags,
        seoTitle: input.seoTitle,
        seoDescription: input.seoDescription,
        metafields: input.metafields as unknown as object,
        lastSyncedAt: now,
      },
    });

    // Upsert variants by (shopId, shopifyVariantId)
    const incomingVariantIds = new Set<string>();
    for (const v of input.variants) {
      incomingVariantIds.add(v.shopifyVariantId);
      await tx.productVariant.upsert({
        where: {
          shopId_shopifyVariantId: {
            shopId,
            shopifyVariantId: v.shopifyVariantId,
          },
        },
        update: {
          productId: product.id,
          title: v.title,
          sku: v.sku,
          barcode: v.barcode,
          price: v.price,
          selectedOptions: v.selectedOptions as unknown as object,
        },
        create: {
          shopId,
          productId: product.id,
          shopifyVariantId: v.shopifyVariantId,
          title: v.title,
          sku: v.sku,
          barcode: v.barcode,
          price: v.price,
          selectedOptions: v.selectedOptions as unknown as object,
        },
      });
    }

    // Remove variants that no longer exist on this product in Shopify
    await tx.productVariant.deleteMany({
      where: {
        shopId,
        productId: product.id,
        ...(incomingVariantIds.size > 0
          ? { shopifyVariantId: { notIn: Array.from(incomingVariantIds) } }
          : {}),
      },
    });

    // Upsert images by (shopId, shopifyImageId)
    const incomingImageIds = new Set<string>();
    for (const img of input.images) {
      incomingImageIds.add(img.shopifyImageId);
      await tx.productImage.upsert({
        where: {
          shopId_shopifyImageId: {
            shopId,
            shopifyImageId: img.shopifyImageId,
          },
        },
        update: {
          productId: product.id,
          url: img.url,
          altText: img.altText,
          position: img.position,
        },
        create: {
          shopId,
          productId: product.id,
          shopifyImageId: img.shopifyImageId,
          url: img.url,
          altText: img.altText,
          position: img.position,
        },
      });
    }

    // Remove images that no longer exist on this product in Shopify
    await tx.productImage.deleteMany({
      where: {
        shopId,
        productId: product.id,
        ...(incomingImageIds.size > 0
          ? { shopifyImageId: { notIn: Array.from(incomingImageIds) } }
          : {}),
      },
    });

    return product;
  });
}

/**
 * Soft-deletes a local product record when deleted in Shopify.
 * Keeps historical audit/update records intact while hiding it from active catalog views.
 */
export async function markShopifyProductDeleted(
  shopId: string,
  shopifyProductId: string,
  db: PrismaClient = defaultDb,
) {
  return db.product.updateMany({
    where: {
      shopId,
      shopifyProductId,
      deletedAt: null,
    },
    data: {
      deletedAt: new Date(),
    },
  });
}

/**
 * Soft-deletes local products that were NOT seen during a full successful catalog sync.
 */
export async function softDeleteMissingProducts(
  shopId: string,
  seenShopifyProductIds: string[],
  db: PrismaClient = defaultDb,
) {
  return db.product.updateMany({
    where: {
      shopId,
      deletedAt: null,
      ...(seenShopifyProductIds.length > 0
        ? { shopifyProductId: { notIn: seenShopifyProductIds } }
        : {}),
    },
    data: {
      deletedAt: new Date(),
    },
  });
}
