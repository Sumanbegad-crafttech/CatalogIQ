import { describe, expect, it, beforeAll, afterAll } from "vitest";
import db from "../db.server";
import { upsertShop } from "../services/auth.server";
import { runCatalogAudit } from "../services/audit.server";
import { runAuditJob } from "../../jobs/audit.job";

describe("Audit engine & re-scan resolution (PostgreSQL integration)", () => {
  const TEST_DOMAIN = "catalogiq-phase4-audit-test.myshopify.com";
  let shopId = "";
  let flawedProductId = "";

  beforeAll(async () => {
    await db.shop.deleteMany({ where: { shopDomain: TEST_DOMAIN } });
    const shop = await upsertShop(TEST_DOMAIN);
    shopId = shop.id;

    // 1 complete product
    const complete = await db.product.create({
      data: {
        shopId,
        shopifyProductId: "gid://shopify/Product/4001",
        title: "Classic Organic Cotton Crew Neck Tee",
        descriptionText:
          "Soft breathable everyday crew neck t-shirt crafted from 100% organic combed cotton with a relaxed regular fit and reinforced shoulder seams.",
        productType: "T-Shirt",
        category: "Apparel & Accessories > Clothing > Shirts & Tops",
        vendor: "Northline",
        status: "ACTIVE",
        tags: ["t-shirt", "cotton", "regular-fit", "solid"],
        seoTitle: "Classic Cotton Crew Tee | Northline",
        seoDescription:
          "Shop our soft 100% organic cotton crew neck tee in a relaxed regular fit.",
      },
    });
    await db.productVariant.create({
      data: {
        shopId,
        productId: complete.id,
        shopifyVariantId: "gid://shopify/ProductVariant/4001-1",
        title: "M / Navy",
        price: "29.00",
        selectedOptions: [
          { name: "Size", value: "M" },
          { name: "Color", value: "Navy" },
        ],
      },
    });
    await db.productImage.create({
      data: {
        shopId,
        productId: complete.id,
        shopifyImageId: "gid://shopify/MediaImage/4001-1",
        url: "https://placehold.co/800x1000",
        altText: "Navy organic cotton tee",
        position: 0,
      },
    });

    // 1 flawed product (missing description, missing image, missing SEO)
    const flawed = await db.product.create({
      data: {
        shopId,
        shopifyProductId: "gid://shopify/Product/4002",
        title: "Tee",
        descriptionText: "",
        productType: "T-Shirt",
        category: "Apparel & Accessories > Clothing > Shirts & Tops",
        status: "ACTIVE",
        tags: ["cotton", "solid"],
      },
    });
    flawedProductId = flawed.id;
  });

  afterAll(async () => {
    await db.shop.deleteMany({ where: { shopDomain: TEST_DOMAIN } });
    await db.$disconnect();
  });

  it("creates AuditScan, saves RULE issues, and calculates product/catalog scores", async () => {
    const result = await runCatalogAudit(shopId, { db });

    expect(result.status).toBe("COMPLETED");
    expect(result.totalProducts).toBe(2);
    expect(result.processedProducts).toBe(2);
    expect(result.issuesFound).toBeGreaterThan(0);
    expect(result.catalogScore).not.toBeNull();
    expect(result.catalogScore!).toBeLessThan(100);

    const openIssues = await db.auditIssue.findMany({
      where: { shopId, productId: flawedProductId, status: "OPEN" },
    });
    const codes = openIssues.map((i) => i.issueCode);
    expect(codes).toContain("TITLE_TOO_SHORT");
    expect(codes).toContain("DESCRIPTION_MISSING");
    expect(codes).toContain("IMAGE_MISSING");
    expect(openIssues.every((i) => i.source === "RULE")).toBe(true);
  });

  it("marks previously OPEN issues as RESOLVED when fixed on re-scan", async () => {
    await db.product.update({
      where: { id: flawedProductId },
      data: {
        title: "Relaxed Cotton Crew Neck T-Shirt",
        descriptionText:
          "Soft everyday crew neck t-shirt crafted from 100% cotton with a relaxed fit and reinforced shoulder seams for durable daily comfort.",
      },
    });

    const rescan = await runCatalogAudit(shopId, { db });
    expect(rescan.status).toBe("COMPLETED");
    expect(rescan.issuesResolved).toBeGreaterThanOrEqual(2);

    const resolved = await db.auditIssue.findMany({
      where: {
        shopId,
        productId: flawedProductId,
        issueCode: { in: ["TITLE_TOO_SHORT", "DESCRIPTION_MISSING"] },
      },
    });
    expect(resolved.every((i) => i.status === "RESOLVED")).toBe(true);
    expect(resolved.every((i) => i.resolvedAt !== null)).toBe(true);
  });

  it("updates BackgroundJob status via runAuditJob", async () => {
    const job = await db.backgroundJob.create({
      data: {
        shopId,
        type: "CATALOG_AUDIT",
        status: "QUEUED",
      },
    });

    const result = await runAuditJob(
      { jobId: job.id, shopId, type: "CATALOG_AUDIT" },
      db,
    );
    expect(result.status).toBe("COMPLETED");

    const saved = await db.backgroundJob.findUnique({ where: { id: job.id } });
    expect(saved?.status).toBe("COMPLETED");
    expect(saved?.processedItems).toBe(2);
    expect(saved?.completedAt).not.toBeNull();
  });
});
