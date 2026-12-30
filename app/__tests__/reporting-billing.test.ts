import { describe, expect, it, beforeAll, afterAll } from "vitest";
import db from "../db.server";
import { upsertShop } from "../services/auth.server";
import { getCatalogReport } from "../services/reporting.server";
import {
  PlanLimitError,
  assertAiRequestLimit,
  assertProductLimit,
  getCurrentBillingPeriod,
  getShopBillingState,
  setShopPlanTestMode,
} from "../services/billing.server";
import { checkAiUsageAllowance } from "../services/ai-enrichment.server";

describe("Reports, usage tracking & server-enforced billing limits (PostgreSQL integration)", () => {
  const TEST_DOMAIN = "catalogiq-phase9-test.myshopify.com";
  let shopId = "";
  let productId = "";

  beforeAll(async () => {
    await db.shop.deleteMany({ where: { shopDomain: TEST_DOMAIN } });
    const shop = await upsertShop(TEST_DOMAIN);
    shopId = shop.id;

    const p = await db.product.create({
      data: {
        shopId,
        shopifyProductId: "gid://shopify/Product/9009",
        title: "Test Dress",
        status: "ACTIVE",
        lastScannedAt: new Date(),
      },
    });
    productId = p.id;

    const s1 = await db.auditScan.create({
      data: {
        shopId,
        status: "COMPLETED",
        totalProducts: 1,
        processedProducts: 1,
        issuesFound: 2,
        catalogScore: 60,
        createdAt: new Date("2026-12-01T00:00:00Z"),
      },
    });
    await db.auditScan.create({
      data: {
        shopId,
        status: "COMPLETED",
        totalProducts: 1,
        processedProducts: 1,
        issuesFound: 1,
        catalogScore: 85,
        createdAt: new Date("2026-12-02T00:00:00Z"),
      },
    });

    await db.auditIssue.createMany({
      data: [
        {
          shopId,
          productId,
          scanId: s1.id,
          fieldKey: "description",
          issueType: "ERROR",
          issueCode: "DESCRIPTION_MISSING",
          message: "Missing",
          whyFlagged: "Empty",
          howToFix: "Add",
          status: "RESOLVED",
          resolvedAt: new Date(),
        },
        {
          shopId,
          productId,
          scanId: s1.id,
          fieldKey: "seoTitle",
          issueType: "WARNING",
          issueCode: "SEO_TITLE_MISSING",
          message: "Missing",
          whyFlagged: "Empty",
          howToFix: "Add",
          status: "OPEN",
        },
      ],
    });

    await db.aiSuggestion.createMany({
      data: [
        { shopId, productId, fieldKey: "title", suggestedValue: "A", status: "PENDING" },
        { shopId, productId, fieldKey: "description", suggestedValue: "B", status: "APPROVED" },
        { shopId, productId, fieldKey: "tags", suggestedValue: "C", status: "REJECTED" },
        { shopId, productId, fieldKey: "seoTitle", suggestedValue: "D", status: "APPLIED" },
      ],
    });
  });

  afterAll(async () => {
    await db.shop.deleteMany({ where: { shopDomain: TEST_DOMAIN } });
    await db.$disconnect();
  });

  it("computes exact report metrics from stored records", async () => {
    const report = await getCatalogReport(shopId, db);
    expect(report.productsScanned).toBe(1);
    expect(report.issuesFoundTotal).toBe(2);
    expect(report.issuesResolved).toBe(1);
    expect(report.openIssues).toBe(1);
    expect(report.suggestionsGenerated).toBe(4);
    expect(report.suggestionsApproved).toBe(2); // APPROVED + APPLIED
    expect(report.suggestionsRejected).toBe(1);
    expect(report.suggestionsApplied).toBe(1);
    expect(report.scoreBefore).toBe(60);
    expect(report.scoreAfter).toBe(85);
    expect(report.scoreDelta).toBe(25);
    expect(report.scoreTrend).toHaveLength(2);
  });

  it("enforces FREE plan limits on the server (bypassing UI)", async () => {
    const { periodStart, periodEnd } = getCurrentBillingPeriod();

    // Product limit: FREE max is 50 (1 existing + 50 additional = 51 -> blocked)
    await expect(assertProductLimit(shopId, 50, db)).rejects.toBeInstanceOf(
      PlanLimitError,
    );

    // Seed 25 AI requests (FREE max is 25)
    await db.usageRecord.create({
      data: {
        shopId,
        usageType: "AI_REQUEST",
        quantity: 25,
        periodStart,
        periodEnd,
      },
    });

    await expect(assertAiRequestLimit(shopId, 1, db)).rejects.toBeInstanceOf(
      PlanLimitError,
    );

    const allowance = await checkAiUsageAllowance(shopId, db);
    expect(allowance.allowed).toBe(false);
    expect(allowance.reason).toContain("Free");
  });

  it("unlocks higher limits after switching plan in test mode", async () => {
    await setShopPlanTestMode(shopId, "STARTER", db);
    const state = await getShopBillingState(shopId, db);
    expect(state.plan.id).toBe("STARTER");
    expect(state.plan.maxAiRequestsPerMonth).toBe(300);

    const allowance = await checkAiUsageAllowance(shopId, db);
    expect(allowance.allowed).toBe(true);
  });
});
