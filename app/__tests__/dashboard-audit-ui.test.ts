import { describe, expect, it, beforeAll, afterAll } from "vitest";
import db from "../db.server";
import { upsertShop } from "../services/auth.server";
import { runCatalogAudit } from "../services/audit.server";
import {
  buildShopifyAdminProductUrl,
  getDashboardData,
  getFilteredProducts,
  getProductDetailForShop,
} from "../services/dashboard.server";

describe("Dashboard & audit UI data layer (PostgreSQL integration)", () => {
  const SHOP_A = "catalogiq-phase5-a.myshopify.com";
  const SHOP_B = "catalogiq-phase5-b.myshopify.com";
  let shopAId = "";
  let shopBId = "";
  let shopBProductId = "";

  beforeAll(async () => {
    await db.shop.deleteMany({
      where: { shopDomain: { in: [SHOP_A, SHOP_B] } },
    });
    const a = await upsertShop(SHOP_A);
    const b = await upsertShop(SHOP_B);
    shopAId = a.id;
    shopBId = b.id;

    // Shop A: 1 complete tee, 1 flawed jeans (missing description + SEO)
    const complete = await db.product.create({
      data: {
        shopId: shopAId,
        shopifyProductId: "gid://shopify/Product/5001",
        title: "Classic Organic Cotton Crew Neck Tee",
        descriptionText:
          "Soft breathable everyday crew neck t-shirt crafted from 100% organic combed cotton with a relaxed regular fit and reinforced shoulder seams.",
        productType: "T-Shirt",
        category: "Apparel & Accessories > Clothing > Shirts & Tops",
        vendor: "Northline",
        status: "ACTIVE",
        tags: ["t-shirt", "cotton", "regular-fit", "solid"],
        seoTitle: "Classic Cotton Crew Tee",
        seoDescription: "Soft 100% organic cotton crew tee.",
      },
    });
    await db.productVariant.create({
      data: {
        shopId: shopAId,
        productId: complete.id,
        shopifyVariantId: "gid://shopify/ProductVariant/5001-1",
        selectedOptions: [
          { name: "Size", value: "M" },
          { name: "Color", value: "Navy" },
        ],
      },
    });
    await db.productImage.create({
      data: {
        shopId: shopAId,
        productId: complete.id,
        shopifyImageId: "gid://shopify/MediaImage/5001-1",
        url: "https://placehold.co/800x1000",
        altText: "Navy tee",
        position: 0,
      },
    });

    await db.product.create({
      data: {
        shopId: shopAId,
        shopifyProductId: "gid://shopify/Product/5002",
        title: "High Rise Wide Leg Denim Jeans",
        descriptionText: "",
        productType: "Jeans",
        category: "Apparel & Accessories > Clothing > Pants > Jeans",
        vendor: "Solstice",
        status: "ACTIVE",
        tags: ["jeans", "denim"],
      },
    });

    // Shop B: 1 isolated product
    const bProd = await db.product.create({
      data: {
        shopId: shopBId,
        shopifyProductId: "gid://shopify/Product/5099",
        title: "Shop B Exclusive Coat",
        status: "ACTIVE",
      },
    });
    shopBProductId = bProd.id;

    await runCatalogAudit(shopAId, { db });
  });

  afterAll(async () => {
    await db.shop.deleteMany({
      where: { shopDomain: { in: [SHOP_A, SHOP_B] } },
    });
    await db.$disconnect();
  });

  it("computes accurate real dashboard metrics", async () => {
    const data = await getDashboardData(shopAId, db);
    expect(data.metrics.totalProducts).toBe(2);
    expect(data.metrics.scannedProducts).toBe(2);
    expect(data.metrics.productsWithNoIssues).toBe(1);
    expect(data.metrics.productsWithIssues).toBe(1);
    expect(data.metrics.openIssues).toBeGreaterThan(0);
    expect(data.metrics.catalogScore).not.toBeNull();
    expect(data.scanHistory).toHaveLength(1);
  });

  it("filters products by search, preset, and severity", async () => {
    const bySearch = await getFilteredProducts(
      shopAId,
      { search: "Denim" },
      db,
    );
    expect(bySearch.totalCount).toBe(1);
    expect(bySearch.products[0].title).toContain("Jeans");

    const byMissingDesc = await getFilteredProducts(
      shopAId,
      { filter: "missing_descriptions" },
      db,
    );
    expect(byMissingDesc.totalCount).toBe(1);
    expect(byMissingDesc.products[0].title).toContain("Jeans");

    const byErrorSeverity = await getFilteredProducts(
      shopAId,
      { severity: "ERROR" },
      db,
    );
    expect(byErrorSeverity.totalCount).toBe(1);
  });

  it("blocks cross-shop product detail access", async () => {
    const leaked = await getProductDetailForShop(shopAId, shopBProductId, db);
    expect(leaked).toBeNull();
  });

  it("builds valid Shopify Admin product URLs", () => {
    expect(
      buildShopifyAdminProductUrl(
        "catalogiq-test.myshopify.com",
        "gid://shopify/Product/123456789",
      ),
    ).toBe("https://admin.shopify.com/store/catalogiq-test/products/123456789");
    expect(buildShopifyAdminProductUrl("", "invalid")).toBeNull();
  });
});
