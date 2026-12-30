import { describe, expect, it, beforeAll, afterAll } from "vitest";
import db from "../db.server";
import { upsertShop } from "../services/auth.server";
import {
  ApprovalTransitionError,
  SuggestionNotFoundError,
  applyBulkSuggestionDecision,
  applySuggestionDecision,
  getFinalApprovedValue,
  isSuggestionReadyToApply,
} from "../services/approval.server";

describe("Approval state machine & shop isolation (PostgreSQL integration)", () => {
  const SHOP_A = "catalogiq-phase7-a.myshopify.com";
  const SHOP_B = "catalogiq-phase7-b.myshopify.com";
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
        shopifyProductId: "gid://shopify/Product/7001",
        title: "Linen Shirt",
        status: "ACTIVE",
      },
    });
    productAId = pA.id;

    const pB = await db.product.create({
      data: {
        shopId: shopBId,
        shopifyProductId: "gid://shopify/Product/7099",
        title: "Shop B Hat",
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

  it("allows PENDING -> APPROVED and creates ApprovalRecord", async () => {
    const sug = await db.aiSuggestion.create({
      data: {
        shopId: shopAId,
        productId: productAId,
        fieldKey: "title",
        suggestedValue: "Relaxed Washed Linen Shirt",
        status: "PENDING",
      },
    });

    const result = await applySuggestionDecision(
      { shopId: shopAId, suggestionId: sug.id, decision: "APPROVED" },
      db,
    );
    expect(result.suggestion.status).toBe("APPROVED");
    expect(result.suggestion.reviewedAt).not.toBeNull();
    expect(result.finalValue).toBe("Relaxed Washed Linen Shirt");
    expect(isSuggestionReadyToApply(result.suggestion.status)).toBe(true);
  });

  it("preserves merchant-edited value as final value on EDITED_APPROVED", async () => {
    const sug = await db.aiSuggestion.create({
      data: {
        shopId: shopAId,
        productId: productAId,
        fieldKey: "seoTitle",
        suggestedValue: "AI Draft SEO Title",
        status: "PENDING",
      },
    });

    const result = await applySuggestionDecision(
      {
        shopId: shopAId,
        suggestionId: sug.id,
        decision: "EDITED_APPROVED",
        editedValue: "Merchant Final SEO Title",
      },
      db,
    );
    expect(result.suggestion.status).toBe("EDITED_APPROVED");
    expect(result.approvalRecord.editedValue).toBe("Merchant Final SEO Title");
    expect(
      getFinalApprovedValue(result.suggestion, result.approvalRecord),
    ).toBe("Merchant Final SEO Title");
  });

  it("rejects empty or overlong edited values", async () => {
    const sug = await db.aiSuggestion.create({
      data: {
        shopId: shopAId,
        productId: productAId,
        fieldKey: "seoTitle",
        suggestedValue: "Valid Draft",
        status: "PENDING",
      },
    });

    await expect(
      applySuggestionDecision(
        {
          shopId: shopAId,
          suggestionId: sug.id,
          decision: "EDITED_APPROVED",
          editedValue: "   ",
        },
        db,
      ),
    ).rejects.toBeInstanceOf(ApprovalTransitionError);

    await expect(
      applySuggestionDecision(
        {
          shopId: shopAId,
          suggestionId: sug.id,
          decision: "EDITED_APPROVED",
          editedValue: "A".repeat(100),
        },
        db,
      ),
    ).rejects.toBeInstanceOf(ApprovalTransitionError);
  });

  it("prevents invalid transitions from REJECTED or APPLIED", async () => {
    const sug = await db.aiSuggestion.create({
      data: {
        shopId: shopAId,
        productId: productAId,
        fieldKey: "description",
        suggestedValue: "Draft description",
        status: "PENDING",
      },
    });

    const rej = await applySuggestionDecision(
      { shopId: shopAId, suggestionId: sug.id, decision: "REJECTED" },
      db,
    );
    expect(isSuggestionReadyToApply(rej.suggestion.status)).toBe(false);
    expect(getFinalApprovedValue(rej.suggestion, rej.approvalRecord)).toBeNull();

    // Cannot approve a rejected suggestion
    await expect(
      applySuggestionDecision(
        { shopId: shopAId, suggestionId: sug.id, decision: "APPROVED" },
        db,
      ),
    ).rejects.toBeInstanceOf(ApprovalTransitionError);

    // Cannot approve an already APPLIED suggestion
    const applied = await db.aiSuggestion.create({
      data: {
        shopId: shopAId,
        productId: productAId,
        fieldKey: "tags",
        suggestedValue: "linen, shirt",
        status: "APPLIED",
      },
    });
    await expect(
      applySuggestionDecision(
        { shopId: shopAId, suggestionId: applied.id, decision: "APPROVED" },
        db,
      ),
    ).rejects.toBeInstanceOf(ApprovalTransitionError);
  });

  it("rejects cross-shop approval attempts", async () => {
    const sugB = await db.aiSuggestion.create({
      data: {
        shopId: shopBId,
        productId: productBId,
        fieldKey: "title",
        suggestedValue: "Shop B Hat Updated",
        status: "PENDING",
      },
    });

    await expect(
      applySuggestionDecision(
        { shopId: shopAId, suggestionId: sugB.id, decision: "APPROVED" },
        db,
      ),
    ).rejects.toBeInstanceOf(SuggestionNotFoundError);
  });

  it("handles bulk approve/reject and reports partial failures", async () => {
    const s1 = await db.aiSuggestion.create({
      data: {
        shopId: shopAId,
        productId: productAId,
        fieldKey: "fit",
        suggestedValue: "Relaxed fit",
        status: "PENDING",
      },
    });
    const sAlready = await db.aiSuggestion.create({
      data: {
        shopId: shopAId,
        productId: productAId,
        fieldKey: "pattern",
        suggestedValue: "Solid",
        status: "REJECTED",
      },
    });

    const bulk = await applyBulkSuggestionDecision(
      shopAId,
      [s1.id, sAlready.id],
      "APPROVED",
      db,
    );
    expect(bulk.succeeded).toBe(1);
    expect(bulk.failed).toBe(1);
  });
});
