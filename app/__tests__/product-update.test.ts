import { describe, expect, it, vi, beforeAll, afterAll } from "vitest";
import db from "../db.server";
import { upsertShop } from "../services/auth.server";
import { applyApprovedSuggestion } from "../services/product-update.server";
import { runBulkUpdateJob } from "../../jobs/bulk-update.job";
import type { AdminGraphQLClient } from "../services/shopify.server";

function jsonRes(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
}

function makeMockSingleProductResponse(id: string, title = "Old Title") {
  return jsonRes({
    data: {
      product: {
        id,
        title,
        descriptionHtml: "<p>Original desc</p>",
        status: "ACTIVE",
        handle: "test-product",
        productType: "T-Shirt",
        vendor: "Northline",
        tags: ["old-tag"],
        category: null,
        seo: { title: "Old SEO", description: "Old SEO desc" },
        variants: { edges: [] },
        media: { edges: [] },
        metafields: { edges: [] },
      },
    },
  });
}

describe("Shopify product update service & bulk job (mock Shopify + Postgres)", () => {
  const SHOP_A = "catalogiq-phase8-a.myshopify.com";
  const SHOP_B = "catalogiq-phase8-b.myshopify.com";
  let shopAId = "";
  let shopBId = "";
  let productAId = "";
  let productBId = "";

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
        shopifyProductId: "gid://shopify/Product/8001",
        title: "Old Title",
        status: "ACTIVE",
      },
    });
    productAId = pA.id;

    const pB = await db.product.create({
      data: {
        shopId: shopBId,
        shopifyProductId: "gid://shopify/Product/8099",
        title: "Shop B Product",
        status: "ACTIVE",
      },
    });
    productBId = pB.id;
  });

  afterAll(async () => {
    await db.shop.deleteMany({
      where: { shopDomain: { in: [SHOP_A, SHOP_B] } },
    });
    await db.$disconnect();
  });

  it("rejects applying PENDING, REJECTED, and cross-shop suggestions", async () => {
    const admin: AdminGraphQLClient = { graphql: vi.fn() };

    const pending = await db.aiSuggestion.create({
      data: {
        shopId: shopAId,
        productId: productAId,
        fieldKey: "title",
        suggestedValue: "New Title",
        status: "PENDING",
      },
    });
    await expect(
      applyApprovedSuggestion(shopAId, pending.id, { db, admin }),
    ).rejects.toThrow(/Cannot apply suggestion/);

    const rejected = await db.aiSuggestion.create({
      data: {
        shopId: shopAId,
        productId: productAId,
        fieldKey: "title",
        suggestedValue: "Rejected Title",
        status: "REJECTED",
      },
    });
    await expect(
      applyApprovedSuggestion(shopAId, rejected.id, { db, admin }),
    ).rejects.toThrow(/Cannot apply suggestion/);

    const shopBSug = await db.aiSuggestion.create({
      data: {
        shopId: shopBId,
        productId: productBId,
        fieldKey: "title",
        suggestedValue: "Cross Shop Title",
        status: "APPROVED",
      },
    });
    await expect(
      applyApprovedSuggestion(shopAId, shopBSug.id, { db, admin }),
    ).rejects.toThrow(/Suggestion not found/);

    expect(admin.graphql).not.toHaveBeenCalled();
  });

  it("applies approved suggestion, records UpdateHistory, and is idempotent on repeat", async () => {
    const sug = await db.aiSuggestion.create({
      data: {
        shopId: shopAId,
        productId: productAId,
        fieldKey: "title",
        suggestedValue: "AI Title",
        status: "EDITED_APPROVED",
      },
    });
    await db.approvalRecord.create({
      data: {
        shopId: shopAId,
        suggestionId: sug.id,
        decision: "EDITED_APPROVED",
        editedValue: "Final Merchant Title",
      },
    });

    const graphql = vi
      .fn()
      // 1. Pre-write fetch
      .mockResolvedValueOnce(
        makeMockSingleProductResponse("gid://shopify/Product/8001", "Old Title"),
      )
      // 2. productUpdate mutation
      .mockResolvedValueOnce(
        jsonRes({
          data: {
            productUpdate: {
              product: { id: "gid://shopify/Product/8001", title: "Final Merchant Title" },
              userErrors: [],
            },
          },
        }),
      )
      // 3. Post-write reconciliation fetch
      .mockResolvedValueOnce(
        makeMockSingleProductResponse(
          "gid://shopify/Product/8001",
          "Final Merchant Title",
        ),
      );

    const admin: AdminGraphQLClient = { graphql };
    const first = await applyApprovedSuggestion(shopAId, sug.id, { db, admin });
    expect(first.status).toBe("APPLIED");
    expect(first.previousValue).toBe("Old Title");
    expect(first.newValue).toBe("Final Merchant Title");

    const history = await db.updateHistory.findMany({
      where: { shopId: shopAId, suggestionId: sug.id },
    });
    expect(history).toHaveLength(1);
    expect(history[0].status).toBe("SUCCESS");

    // Re-running must be idempotent (zero extra GraphQL calls)
    const second = await applyApprovedSuggestion(shopAId, sug.id, { db, admin });
    expect(second.status).toBe("SKIPPED_ALREADY_APPLIED");
    expect(graphql).toHaveBeenCalledTimes(3);
  });

  it("handles Shopify userErrors safely and marks APPLY_FAILED", async () => {
    const sug = await db.aiSuggestion.create({
      data: {
        shopId: shopAId,
        productId: productAId,
        fieldKey: "material",
        suggestedValue: "Cotton",
        status: "APPROVED",
      },
    });

    const graphql = vi
      .fn()
      .mockResolvedValueOnce(
        makeMockSingleProductResponse("gid://shopify/Product/8001"),
      )
      .mockResolvedValueOnce(
        jsonRes({
          data: {
            metafieldsSet: {
              metafields: [],
              userErrors: [{ field: ["value"], message: "Invalid metafield value" }],
            },
          },
        }),
      );

    const res = await applyApprovedSuggestion(shopAId, sug.id, {
      db,
      admin: { graphql },
    });
    expect(res.status).toBe("APPLY_FAILED");
    expect(res.errorMessage).toContain("Invalid metafield value");

    const updated = await db.aiSuggestion.findUnique({ where: { id: sug.id } });
    expect(updated?.status).toBe("APPLY_FAILED");
  });

  it("reports partial batch failures accurately in runBulkUpdateJob", async () => {
    const good = await db.aiSuggestion.create({
      data: {
        shopId: shopAId,
        productId: productAId,
        fieldKey: "seoTitle",
        suggestedValue: "Updated SEO Title",
        status: "APPROVED",
      },
    });
    const badUnapproved = await db.aiSuggestion.create({
      data: {
        shopId: shopAId,
        productId: productAId,
        fieldKey: "tags",
        suggestedValue: "cotton, tee",
        status: "PENDING",
      },
    });

    const job = await db.backgroundJob.create({
      data: { shopId: shopAId, type: "BULK_UPDATE", status: "QUEUED" },
    });

    const graphql = vi
      .fn()
      .mockResolvedValueOnce(
        makeMockSingleProductResponse("gid://shopify/Product/8001"),
      )
      .mockResolvedValueOnce(
        jsonRes({
          data: {
            productUpdate: {
              product: { id: "gid://shopify/Product/8001" },
              userErrors: [],
            },
          },
        }),
      )
      .mockResolvedValueOnce(
        makeMockSingleProductResponse("gid://shopify/Product/8001"),
      );

    const bulk = await runBulkUpdateJob(
      {
        jobId: job.id,
        shopId: shopAId,
        type: "BULK_UPDATE",
        options: { suggestionIds: [good.id, badUnapproved.id] },
      },
      { db, getAdminClient: async () => ({ graphql }) },
    );

    expect(bulk.status).toBe("COMPLETED_WITH_ERRORS");
    expect(bulk.successItems).toBe(1);
    expect(bulk.failedItems).toBe(1);
  });
});
