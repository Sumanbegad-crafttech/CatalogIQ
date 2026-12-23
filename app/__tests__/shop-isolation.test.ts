import { describe, expect, it, vi, beforeAll, afterAll } from "vitest";
import db from "../db.server";
import { createShopRepository } from "../services/shop-repository.server";

// Mock authenticate.admin for auth tests without hitting Shopify servers
vi.mock("../shopify.server", () => ({
  authenticate: {
    admin: vi.fn(),
  },
}));

import { authenticate } from "../shopify.server";
import {
  requireShop,
  upsertShop,
  markShopUninstalled,
  UnauthorizedShopError,
} from "../services/auth.server";

const SHOP_A_DOMAIN = "catalogiq-test-shop-a.myshopify.com";
const SHOP_B_DOMAIN = "catalogiq-test-shop-b.myshopify.com";

describe("Shop authorization helpers", () => {
  it("rejects empty shopId in createShopRepository", () => {
    expect(() => createShopRepository("", db)).toThrow(/non-empty shopId/);
  });

  it("rejects unauthenticated requests in requireShop", async () => {
    vi.mocked(authenticate.admin).mockRejectedValueOnce(
      new Response("Unauthorized", { status: 401 }),
    );
    const req = new Request("https://app.example.com/app");
    await expect(requireShop(req)).rejects.toBeTruthy();
  });

  it("rejects session without shop domain", async () => {
    vi.mocked(authenticate.admin).mockResolvedValueOnce({
      session: { shop: "" },
      admin: {},
    } as never);
    const req = new Request(
      "https://app.example.com/app?shop=evil-override.myshopify.com&shopId=fake",
    );
    await expect(requireShop(req)).rejects.toBeInstanceOf(
      UnauthorizedShopError,
    );
  });

  it("uses authenticated session shop and ignores query param spoofing", async () => {
    const shop = await upsertShop(SHOP_A_DOMAIN);
    vi.mocked(authenticate.admin).mockResolvedValueOnce({
      session: { shop: SHOP_A_DOMAIN },
      admin: {},
    } as never);

    const req = new Request(
      `https://app.example.com/app?shop=${SHOP_B_DOMAIN}&shopId=spoofed-id`,
    );
    const result = await requireShop(req);
    expect(result.shop.id).toBe(shop.id);
    expect(result.shop.shopDomain).toBe(SHOP_A_DOMAIN);
  });
});

describe("Cross-shop database isolation (PostgreSQL integration)", () => {
  let shopAId = "";
  let shopBId = "";
  let shopBProductId = "";
  let shopBScanId = "";
  let shopBIssueId = "";
  let shopBSuggestionId = "";
  let shopBJobId = "";

  beforeAll(async () => {
    // Clean any leftover test rows first
    await db.shop.deleteMany({
      where: { shopDomain: { in: [SHOP_A_DOMAIN, SHOP_B_DOMAIN] } },
    });

    const shopA = await upsertShop(SHOP_A_DOMAIN);
    const shopB = await upsertShop(SHOP_B_DOMAIN);
    shopAId = shopA.id;
    shopBId = shopB.id;

    const repoB = createShopRepository(shopBId, db);

    const productB = await repoB.products.upsert("gid://shopify/Product/2001", {
      title: "Shop B Silk Dress",
      status: "ACTIVE",
      tags: ["silk", "dress"],
    });
    shopBProductId = productB.id;

    const scanB = await repoB.auditScans.create({
      status: "COMPLETED",
      totalProducts: 1,
      processedProducts: 1,
      issuesFound: 1,
    });
    shopBScanId = scanB.id;

    const issueB = await db.auditIssue.create({
      data: {
        shopId: shopBId,
        productId: shopBProductId,
        scanId: shopBScanId,
        fieldKey: "description",
        issueType: "ERROR",
        issueCode: "DESCRIPTION_MISSING",
        message: "Description is missing",
        whyFlagged: "Empty description",
        howToFix: "Add a product description",
      },
    });
    shopBIssueId = issueB.id;

    const suggestionB = await db.aiSuggestion.create({
      data: {
        shopId: shopBId,
        productId: shopBProductId,
        fieldKey: "description",
        suggestedValue: "Elegant silk dress.",
        status: "PENDING",
      },
    });
    shopBSuggestionId = suggestionB.id;

    const jobB = await repoB.backgroundJobs.create({
      type: "CATALOG_AUDIT",
      status: "COMPLETED",
      totalItems: 1,
      processedItems: 1,
      successItems: 1,
    });
    shopBJobId = jobB.id;
  });

  afterAll(async () => {
    await db.shop.deleteMany({
      where: { shopDomain: { in: [SHOP_A_DOMAIN, SHOP_B_DOMAIN] } },
    });
    await db.$disconnect();
  });

  it("prevents Shop A from reading Shop B records", async () => {
    const repoA = createShopRepository(shopAId, db);

    expect(await repoA.products.list()).toEqual([]);
    expect(await repoA.products.findById(shopBProductId)).toBeNull();
    expect(
      await repoA.products.findByShopifyId("gid://shopify/Product/2001"),
    ).toBeNull();
    expect(await repoA.auditScans.findById(shopBScanId)).toBeNull();
    expect(await repoA.auditIssues.findById(shopBIssueId)).toBeNull();
    expect(await repoA.aiSuggestions.findById(shopBSuggestionId)).toBeNull();
    expect(await repoA.backgroundJobs.findById(shopBJobId)).toBeNull();
  });

  it("prevents Shop A from updating Shop B records", async () => {
    const repoA = createShopRepository(shopAId, db);
    const repoB = createShopRepository(shopBId, db);

    const productUpdate = await repoA.products.updateById(shopBProductId, {
      title: "HACKED TITLE",
    });
    expect(productUpdate.count).toBe(0);

    const suggestionUpdate = await repoA.aiSuggestions.updateStatusById(
      shopBSuggestionId,
      "APPROVED",
    );
    expect(suggestionUpdate.count).toBe(0);

    const productBAfter = await repoB.products.findById(shopBProductId);
    expect(productBAfter?.title).toBe("Shop B Silk Dress");

    const suggestionBAfter =
      await repoB.aiSuggestions.findById(shopBSuggestionId);
    expect(suggestionBAfter?.status).toBe("PENDING");
  });

  it("prevents Shop A from deleting Shop B records", async () => {
    const repoA = createShopRepository(shopAId, db);
    const repoB = createShopRepository(shopBId, db);

    const prodDelete = await repoA.products.deleteById(shopBProductId);
    expect(prodDelete.count).toBe(0);

    const sugDelete = await repoA.aiSuggestions.deleteById(shopBSuggestionId);
    expect(sugDelete.count).toBe(0);

    expect(await repoB.products.findById(shopBProductId)).not.toBeNull();
    expect(
      await repoB.aiSuggestions.findById(shopBSuggestionId),
    ).not.toBeNull();
  });

  it("marks shop uninstalled without deleting records in Phase 2", async () => {
    await markShopUninstalled(SHOP_B_DOMAIN);
    const shopB = await db.shop.findUnique({
      where: { shopDomain: SHOP_B_DOMAIN },
    });
    expect(shopB?.isActive).toBe(false);
    expect(shopB?.uninstalledAt).not.toBeNull();
  });
});
