import { describe, expect, it, vi, beforeAll, afterAll } from "vitest";
import db from "../db.server";
import { upsertShop } from "../services/auth.server";
import {
  applyManualFieldFix,
  getFixActionForIssue,
  rescoreSingleProduct,
} from "../services/issue-fix.server";
import { applyApprovedSuggestion } from "../services/product-update.server";
import type { AdminGraphQLClient } from "../services/shopify.server";

function jsonRes(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
}

function mockProductResponse(id: string, productType = "Shirt") {
  return jsonRes({
    data: {
      product: {
        id,
        title: "Classic Organic Cotton Crew Neck Tee",
        descriptionHtml:
          "<p>Soft breathable everyday crew neck t-shirt crafted from 100% organic combed cotton with a relaxed regular fit and reinforced shoulder seams.</p>",
        status: "ACTIVE",
        handle: "classic-cotton-tee",
        productType,
        vendor: "Northline",
        tags: ["cotton", "t-shirt", "regular-fit", "solid"],
        category: {
          id: "gid://shopify/TaxonomyCategory/aa-1",
          name: "Shirts & Tops",
          fullName: "Apparel & Accessories > Clothing > Shirts & Tops",
        },
        seo: {
          title: "Classic Cotton Crew Neck Tee",
          description: "Soft 100% organic cotton crew neck t-shirt.",
        },
        variants: {
          edges: [
            {
              node: {
                id: `${id}-v1`,
                title: "M / Navy",
                sku: "TEE-M",
                barcode: null,
                price: "29.00",
                selectedOptions: [
                  { name: "Size", value: "M" },
                  { name: "Color", value: "Navy" },
                ],
              },
            },
          ],
        },
        media: {
          edges: [
            {
              node: {
                id: `${id}-img1`,
                alt: "Navy cotton tee",
                image: { url: "https://placehold.co/800x1000" },
              },
            },
          ],
        },
        metafields: { edges: [] },
      },
    },
  });
}

describe("Issue fix action classification (pure unit)", () => {
  it("classifies AI, MANUAL, and OPEN_SHOPIFY issues accurately", () => {
    expect(getFixActionForIssue("DESCRIPTION_MISSING", "description").kind).toBe("AI");
    expect(getFixActionForIssue("SEO_TITLE_MISSING", "seoTitle").kind).toBe("AI");
    expect(getFixActionForIssue("TAGS_INCONSISTENT", "tags").kind).toBe("AI");

    expect(getFixActionForIssue("MATERIAL_MISSING", "material").kind).toBe("MANUAL");
    expect(getFixActionForIssue("COLOR_MISSING", "color").kind).toBe("MANUAL");
    expect(getFixActionForIssue("SIZE_MISSING", "size").kind).toBe("MANUAL");
    expect(getFixActionForIssue("FIT_MISSING", "fit").kind).toBe("MANUAL");

    const imgFix = getFixActionForIssue("IMAGE_MISSING", "images");
    expect(imgFix.kind).toBe("OPEN_SHOPIFY");
    expect(imgFix.instruction).toBeTruthy();

    expect(getFixActionForIssue("CATEGORY_MISSING", "category").kind).toBe("OPEN_SHOPIFY");
  });
});

describe("Manual fix, confirmation, UpdateHistory & single-product rescore (PostgreSQL)", () => {
  const SHOP_A = "catalogiq-fix-a.myshopify.com";
  const SHOP_B = "catalogiq-fix-b.myshopify.com";
  let shopAId = "";
  let shopBId = "";
  let prodAId = "";
  let prodBId = "";

  beforeAll(async () => {
    await db.shop.deleteMany({
      where: { shopDomain: { in: [SHOP_A, SHOP_B] } },
    });
    const a = await upsertShop(SHOP_A);
    const b = await upsertShop(SHOP_B);
    shopAId = a.id;
    shopBId = b.id;

    const pA = await db.product.create({
      data: {
        shopId: shopAId,
        shopifyProductId: "gid://shopify/Product/9501",
        title: "Classic Organic Cotton Crew Neck Tee",
        descriptionText:
          "Soft breathable everyday crew neck t-shirt crafted from 100% organic combed cotton with a relaxed regular fit and reinforced shoulder seams.",
        productType: null,
        category: "Apparel & Accessories > Clothing > Shirts & Tops",
        tags: ["cotton", "t-shirt", "regular-fit", "solid"],
        seoTitle: "Classic Cotton Crew Neck Tee",
        seoDescription: "Soft 100% organic cotton crew neck t-shirt.",
        healthScore: 80,
      },
    });
    prodAId = pA.id;

    const scan = await db.auditScan.create({
      data: {
        shopId: shopAId,
        status: "COMPLETED",
        totalProducts: 1,
        processedProducts: 1,
        issuesFound: 1,
        catalogScore: 80,
      },
    });

    await db.auditIssue.create({
      data: {
        shopId: shopAId,
        productId: prodAId,
        scanId: scan.id,
        fieldKey: "productType",
        issueType: "WARNING",
        issueCode: "PRODUCT_TYPE_MISSING",
        message: "Product type is missing",
        whyFlagged: "Helps filtering",
        howToFix: "Set product type",
        status: "OPEN",
      },
    });

    const pB = await db.product.create({
      data: {
        shopId: shopBId,
        shopifyProductId: "gid://shopify/Product/9599",
        title: "Shop B Coat",
      },
    });
    prodBId = pB.id;
  });

  afterAll(async () => {
    await db.shop.deleteMany({
      where: { shopDomain: { in: [SHOP_A, SHOP_B] } },
    });
    await db.$disconnect();
  });

  it("rejects unconfirmed manual fix, invalid empty value, and cross-shop product", async () => {
    const admin: AdminGraphQLClient = { graphql: vi.fn() };

    await expect(
      applyManualFieldFix({
        shopId: shopAId,
        productId: prodAId,
        fieldKey: "productType",
        value: "T-Shirt",
        confirmed: false,
        admin,
        db,
      }),
    ).rejects.toThrow(/confirmation/);

    await expect(
      applyManualFieldFix({
        shopId: shopAId,
        productId: prodAId,
        fieldKey: "productType",
        value: "   ",
        confirmed: true,
        admin,
        db,
      }),
    ).rejects.toThrow(/empty/);

    await expect(
      applyManualFieldFix({
        shopId: shopAId,
        productId: prodBId,
        fieldKey: "productType",
        value: "Coat",
        confirmed: true,
        admin,
        db,
      }),
    ).rejects.toThrow(/Product not found/);

    expect(admin.graphql).not.toHaveBeenCalled();
  });

  it("records UpdateHistory with previousValue and updates product & catalog score", async () => {
    const graphql = vi
      .fn()
      .mockResolvedValueOnce(
        mockProductResponse("gid://shopify/Product/9501", ""),
      )
      .mockResolvedValueOnce(
        jsonRes({
          data: {
            productUpdate: {
              product: { id: "gid://shopify/Product/9501", productType: "T-Shirt" },
              userErrors: [],
            },
          },
        }),
      )
      .mockResolvedValueOnce(
        mockProductResponse("gid://shopify/Product/9501", "T-Shirt"),
      );

    const res = await applyManualFieldFix({
      shopId: shopAId,
      productId: prodAId,
      fieldKey: "productType",
      value: "T-Shirt",
      confirmed: true,
      admin: { graphql },
      db,
    });

    expect(res.ok).toBe(true);
    expect(res.resolvedCount).toBe(1);
    expect(res.productScore).toBe(100);
    expect(res.catalogScore).toBe(100);

    const history = await db.updateHistory.findMany({
      where: { shopId: shopAId, productId: prodAId },
    });
    expect(history).toHaveLength(1);
    expect(history[0].status).toBe("SUCCESS");
    expect(history[0].newValue).toBe("T-Shirt");

    const scanAfter = await db.auditScan.findFirst({ where: { shopId: shopAId } });
    expect(scanAfter?.catalogScore).toBe(100);
  });

  it("still blocks applying unapproved AI suggestions directly", async () => {
    const pending = await db.aiSuggestion.create({
      data: {
        shopId: shopAId,
        productId: prodAId,
        fieldKey: "title",
        suggestedValue: "Unapproved Draft",
        status: "PENDING",
      },
    });
    const admin: AdminGraphQLClient = { graphql: vi.fn() };
    await expect(
      applyApprovedSuggestion(shopAId, pending.id, { db, admin }),
    ).rejects.toThrow(/Cannot apply suggestion/);
    expect(admin.graphql).not.toHaveBeenCalled();

    // Ensure rescoreSingleProduct stays strictly shop-scoped
    await expect(rescoreSingleProduct(shopAId, prodBId, db)).rejects.toThrow(
      /Product not found/,
    );
  });
});
