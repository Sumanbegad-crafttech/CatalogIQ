import { describe, expect, it, vi, beforeAll, afterAll } from "vitest";
import db from "../db.server";
import { markShopUninstalled, upsertShop } from "../services/auth.server";
import { parseBulkProductsJsonl } from "../services/shopify.server";
import {
  ALL_AUDIT_RULES,
  evaluateProductRules,
  type AuditProductInput,
} from "../rules";
import { calculateProductScore } from "../services/scoring.server";
import { redactShopData } from "../services/privacy.server";
import { logEvent } from "../services/logger.server";

describe("Scale test (2,000+ mock products)", () => {
  it("parses 2,100 JSONL products and runs deterministic audits cleanly", () => {
    const count = 2100;
    const lines: string[] = [];
    for (let i = 1; i <= count; i += 1) {
      lines.push(
        JSON.stringify({
          id: `gid://shopify/Product/${i}`,
          title: i % 5 === 0 ? "Tee" : `Classic Cotton Crew Tee ${i}`,
          descriptionHtml:
            i % 4 === 0
              ? ""
              : "<p>Soft everyday organic cotton t-shirt crafted with a relaxed regular fit and durable seams.</p>",
          status: "ACTIVE",
          productType: "T-Shirt",
          category: { fullName: "Apparel & Accessories > Clothing > Shirts & Tops" },
          tags: i % 3 === 0 ? [] : ["cotton", "t-shirt", "solid", "regular-fit"],
          seo: {
            title: `Crew Tee ${i}`,
            description: "Soft cotton crew neck tee for everyday wear.",
          },
        }),
      );
    }

    const parsed = parseBulkProductsJsonl(lines.join("\n"));
    expect(parsed.errors).toHaveLength(0);
    expect(parsed.products).toHaveLength(count);

    let totalScore = 0;
    for (const p of parsed.products) {
      const input: AuditProductInput = {
        id: p.shopifyProductId,
        shopifyProductId: p.shopifyProductId,
        title: p.title,
        descriptionText: p.descriptionHtml ? "Soft everyday organic cotton t-shirt crafted with a relaxed regular fit and durable seams." : "",
        descriptionHtml: p.descriptionHtml,
        productType: p.productType,
        category: p.category,
        vendor: p.vendor,
        status: p.status,
        tags: p.tags,
        seoTitle: p.seoTitle,
        seoDescription: p.seoDescription,
        variants: [],
        images: [],
        metafields: [],
      };
      const evalRes = evaluateProductRules(input, ALL_AUDIT_RULES);
      totalScore += calculateProductScore(evalRes);
    }

    const avg = totalScore / count;
    expect(avg).toBeGreaterThan(0);
    expect(avg).toBeLessThanOrEqual(100);
  });
});

describe("Privacy redaction, uninstall/reinstall & logger hygiene", () => {
  const SHOP_DEL = "catalogiq-phase10-del.myshopify.com";
  const SHOP_KEEP = "catalogiq-phase10-keep.myshopify.com";

  beforeAll(async () => {
    await db.shop.deleteMany({
      where: { shopDomain: { in: [SHOP_DEL, SHOP_KEEP] } },
    });
    await db.session.deleteMany({
      where: { shop: { in: [SHOP_DEL, SHOP_KEEP] } },
    });
  });

  afterAll(async () => {
    await db.shop.deleteMany({
      where: { shopDomain: { in: [SHOP_DEL, SHOP_KEEP] } },
    });
    await db.session.deleteMany({
      where: { shop: { in: [SHOP_DEL, SHOP_KEEP] } },
    });
    await db.$disconnect();
  });

  it("handles uninstall and reinstall reactivation cleanly", async () => {
    const shop = await upsertShop(SHOP_DEL);
    expect(shop.isActive).toBe(true);

    await markShopUninstalled(SHOP_DEL);
    const afterUninstall = await db.shop.findUnique({
      where: { shopDomain: SHOP_DEL },
    });
    expect(afterUninstall?.isActive).toBe(false);
    expect(afterUninstall?.uninstalledAt).not.toBeNull();

    const reinstalled = await upsertShop(SHOP_DEL);
    expect(reinstalled.isActive).toBe(true);
    expect(reinstalled.uninstalledAt).toBeNull();
  });

  it("deletes all shop data and sessions on shop/redact without touching other shops", async () => {
    const delShop = await upsertShop(SHOP_DEL);
    const keepShop = await upsertShop(SHOP_KEEP);

    await db.product.create({
      data: {
        shopId: delShop.id,
        shopifyProductId: "gid://shopify/Product/10001",
        title: "Delete Me",
      },
    });
    await db.session.create({
      data: {
        id: `offline_${SHOP_DEL}`,
        shop: SHOP_DEL,
        state: "state",
        accessToken: "secret-token-never-log",
      },
    });
    await db.product.create({
      data: {
        shopId: keepShop.id,
        shopifyProductId: "gid://shopify/Product/10002",
        title: "Keep Me",
      },
    });

    const res = await redactShopData(SHOP_DEL, db);
    expect(res.deletedShops).toBe(1);
    expect(res.deletedSessions).toBe(1);

    expect(await db.shop.findUnique({ where: { shopDomain: SHOP_DEL } })).toBeNull();
    expect(await db.session.findMany({ where: { shop: SHOP_DEL } })).toHaveLength(0);
    expect(await db.product.findMany({ where: { shopId: keepShop.id } })).toHaveLength(1);
  });

  it("redacts sensitive keys in structured logs", () => {
    const spy = vi.spyOn(console, "log").mockImplementation(() => {});
    logEvent("info", "test.secret_check", {
      accessToken: "shpat_super_secret",
      ai_provider_api_key: "AIza_super_secret",
      shop: "example.myshopify.com",
    });
    const output = String(spy.mock.calls[0]?.[0] ?? "");
    expect(output).not.toContain("shpat_super_secret");
    expect(output).not.toContain("AIza_super_secret");
    expect(output).toContain("[REDACTED]");
    spy.mockRestore();
  });
});
