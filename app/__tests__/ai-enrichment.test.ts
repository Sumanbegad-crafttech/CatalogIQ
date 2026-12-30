import fs from "node:fs";
import path from "node:path";
import { describe, expect, it, vi, beforeAll, afterAll } from "vitest";
import db from "../db.server";
import { upsertShop } from "../services/auth.server";
import { AiEnrichmentOutputSchema } from "../schemas/ai-enrichment.schema";
import {
  detectUnsupportedClaims,
  stripCodeFences,
  type PromptProductInput,
} from "../services/ai-prompt.server";
import {
  AIProviderError,
  GeminiProvider,
  MockAIProvider,
} from "../services/ai-provider.server";
import {
  generateSuggestionsForProduct,
  generateValidatedEnrichment,
  isNoOpSuggestion,
} from "../services/ai-enrichment.server";
import { runAiEnrichmentJob } from "../../jobs/ai-enrichment.job";

const VALID_PAYLOAD = {
  title: "Classic Cotton Crew Neck Tee",
  description: "Soft everyday crew neck t-shirt crafted from cotton.",
  highlights: ["Cotton fabric", "Crew neckline"],
  seoTitle: "Classic Cotton Crew Tee",
  seoDescription: "Shop our soft everyday cotton crew neck t-shirt.",
  tags: ["cotton", "crew-neck"],
  attributes: {
    color: { value: "Navy", evidence: "variant_option" },
    material: { value: "Cotton", evidence: "title" },
    fit: { value: null, evidence: null },
    pattern: { value: null, evidence: null },
  },
  unsupportedFields: ["fit", "pattern"],
  explanation: "Improved clarity using only facts from the title and variants.",
};

const SOURCE_PRODUCT: PromptProductInput = {
  title: "Cotton Crew Tee",
  descriptionText: "Everyday t-shirt.",
  productType: "T-Shirt",
  category: "Apparel & Accessories > Clothing > Shirts & Tops",
  vendor: "Northline",
  tags: ["tee"],
  variants: [
    {
      selectedOptions: [
        { name: "Size", value: "M" },
        { name: "Color", value: "Navy" },
      ],
    },
  ],
  metafields: [],
};

describe("AI enrichment schemas & prompt safety (unit)", () => {
  it("validates valid output and rejects extra keys or missing evidence", () => {
    expect(AiEnrichmentOutputSchema.safeParse(VALID_PAYLOAD).success).toBe(true);

    // Extra field must fail `.strict()`
    expect(
      AiEnrichmentOutputSchema.safeParse({ ...VALID_PAYLOAD, extraField: 123 })
        .success,
    ).toBe(false);

    // Non-null attribute without evidence must fail refine
    expect(
      AiEnrichmentOutputSchema.safeParse({
        ...VALID_PAYLOAD,
        attributes: {
          ...VALID_PAYLOAD.attributes,
          material: { value: "Cotton", evidence: null },
        },
      }).success,
    ).toBe(false);
  });

  it("strips markdown code fences safely", () => {
    expect(stripCodeFences("```json\n{\"a\":1}\n```")).toBe('{"a":1}');
    expect(stripCodeFences("{\"a\":1}")).toBe('{"a":1}');
  });

  it("detects unsupported materials, percentages, certifications, and measurements", () => {
    const flagged = detectUnsupportedClaims(
      "Made from 100% organic silk, GOTS certified, 240 gsm heavyweight waterproof finish.",
      SOURCE_PRODUCT,
    );
    expect(flagged).toContain("material:silk");
    expect(flagged).toContain("percentage:100%");
    expect(flagged).toContain("claim:gots");
    expect(flagged).toContain("claim:waterproof");
    expect(flagged).toContain("measurement:240 gsm");
  });

  it("retries once with repair prompt when first response is malformed", async () => {
    const mock = new MockAIProvider((_, idx) =>
      idx === 0 ? "not json at all" : JSON.stringify(VALID_PAYLOAD),
    );
    const result = await generateValidatedEnrichment(mock, SOURCE_PRODUCT, [
      "title",
      "description",
    ]);
    expect(result.repaired).toBe(true);
    expect(result.data.title).toBe(VALID_PAYLOAD.title);
  });

  it("rejects safely after failed repair attempt", async () => {
    const mock = new MockAIProvider(() => "{broken-json");
    await expect(
      generateValidatedEnrichment(mock, SOURCE_PRODUCT, ["title"]),
    ).rejects.toBeInstanceOf(AIProviderError);
  });

  it("handles Gemini rate-limit retries and timeout errors", async () => {
    const waits: number[] = [];
    const fetchRateLimit = vi
      .fn()
      .mockResolvedValueOnce(new Response("rate limited", { status: 429 }))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            candidates: [
              {
                finishReason: "STOP",
                content: { parts: [{ text: JSON.stringify(VALID_PAYLOAD) }] },
              },
            ],
            usageMetadata: { totalTokenCount: 250 },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      );

    const provider = new GeminiProvider({
      apiKey: "test-key",
      fetchFn: fetchRateLimit as unknown as typeof fetch,
      sleepFn: async (ms) => {
        waits.push(ms);
      },
      baseBackoffMs: 50,
    });

    const res = await provider.generateStructured({
      systemPrompt: "sys",
      userPrompt: "usr",
    });
    expect(fetchRateLimit).toHaveBeenCalledTimes(2);
    expect(waits).toEqual([50]);
    expect(res.tokensUsed).toBe(250);

    // Timeout case
    const timeoutFetch = vi.fn().mockRejectedValueOnce(
      Object.assign(new Error("The operation was aborted"), {
        name: "AbortError",
      }),
    );
    const timeoutProvider = new GeminiProvider({
      apiKey: "test-key",
      fetchFn: timeoutFetch as unknown as typeof fetch,
      maxRetries: 0,
    });
    await expect(
      timeoutProvider.generateStructured({
        systemPrompt: "sys",
        userPrompt: "usr",
      }),
    ).rejects.toMatchObject({ code: "TIMEOUT" });
  });

  it("proves AI enrichment modules never import or call Shopify write mutations", () => {
    const files = [
      path.resolve("app/services/ai-enrichment.server.ts"),
      path.resolve("app/services/ai-prompt.server.ts"),
      path.resolve("app/services/ai-provider.server.ts"),
    ];

    for (const filePath of files) {
      const content = fs.readFileSync(filePath, "utf8");
      expect(content).not.toMatch(/from\s+["']\.\/shopify\.server["']/);
      expect(content).not.toMatch(/productUpdate|productCreate|productVariantsBulkUpdate|metafieldsSet/);
    }
  });
});

describe("AI enrichment persistence, scoping & batch job (PostgreSQL integration)", () => {
  const SHOP_A = "catalogiq-phase6-a.myshopify.com";
  const SHOP_B = "catalogiq-phase6-b.myshopify.com";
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
        shopifyProductId: "gid://shopify/Product/6001",
        title: "Basic Crew Tee",
        descriptionText: "Simple tee.",
        status: "ACTIVE",
        tags: ["tee"],
      },
    });
    productAId = pA.id;

    const pB = await db.product.create({
      data: {
        shopId: shopBId,
        shopifyProductId: "gid://shopify/Product/6099",
        title: "Shop B Secret Jacket",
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

  it("saves PENDING suggestions, flags unsupported claims, and logs usage records", async () => {
    const mock = new MockAIProvider(() =>
      JSON.stringify({
        ...VALID_PAYLOAD,
        description:
          "Soft tee made with 100% organic silk and GOTS certification.",
      }),
    );

    const res = await generateSuggestionsForProduct(shopAId, productAId, {
      db,
      provider: mock,
    });
    expect(res.savedCount).toBeGreaterThan(0);

    const saved = await db.aiSuggestion.findMany({
      where: { shopId: shopAId, productId: productAId },
    });
    expect(saved.every((s) => s.status === "PENDING")).toBe(true);

    const descSuggestion = saved.find((s) => s.fieldKey === "description");
    expect(descSuggestion?.evidenceStatus).toBe("NEEDS_CONFIRMATION");

    const usage = await db.usageRecord.findMany({ where: { shopId: shopAId } });
    expect(usage.some((u) => u.usageType === "AI_REQUEST")).toBe(true);
    expect(usage.some((u) => u.usageType === "AI_FIELDS_GENERATED")).toBe(true);
  });

  it("skips fields with open suggestions (no AI call) and deduplicates requestedFields", async () => {
    const dedupeProduct = await db.product.create({
      data: {
        shopId: shopAId,
        shopifyProductId: "gid://shopify/Product/6002",
        title: "Dedupe Test Tee",
        descriptionText: "Short tee.",
        status: "ACTIVE",
        tags: ["tee"],
      },
    });

    const spyGenerate = vi.fn().mockResolvedValue({
      rawText: JSON.stringify(VALID_PAYLOAD),
      provider: "mock",
      model: "mock-v1",
      tokensUsed: 100,
    });
    const spyProvider = {
      name: "mock",
      model: "mock-v1",
      generateStructured: spyGenerate,
    };

    const first = await generateSuggestionsForProduct(shopAId, dedupeProduct.id, {
      db,
      provider: spyProvider,
      requestedFields: ["title", "title", "description", "description"],
    });
    expect(spyGenerate).toHaveBeenCalledTimes(1);
    expect(first.savedCount).toBe(2);
    expect(first.skippedFields).toEqual([]);

    // Second run with the same fields must skip both and NOT call the AI provider
    const second = await generateSuggestionsForProduct(shopAId, dedupeProduct.id, {
      db,
      provider: spyProvider,
      requestedFields: ["title", "description"],
    });
    expect(spyGenerate).toHaveBeenCalledTimes(1);
    expect(second.savedCount).toBe(0);
    expect(second.skippedFields).toEqual(["title", "description"]);

    const openRows = await db.aiSuggestion.findMany({
      where: {
        shopId: shopAId,
        productId: dedupeProduct.id,
        status: { in: ["PENDING", "APPROVED", "EDITED_APPROVED"] },
      },
    });
    expect(openRows).toHaveLength(2);
  });

  it("skips no-op AI suggestions (trim, case, tag order) and saves field-specific explanations", async () => {
    expect(isNoOpSuggestion("title", "Cotton Tee", "  cotton   tee ")).toBe(true);
    expect(
      isNoOpSuggestion("tags", "Winter, Sport, Accessory", "accessory, winter, sport"),
    ).toBe(true);
    expect(isNoOpSuggestion("tags", "Winter, Sport", "Winter, Summer")).toBe(false);

    const noopProduct = await db.product.create({
      data: {
        shopId: shopAId,
        shopifyProductId: "gid://shopify/Product/6003",
        title: "Noop Tee",
        descriptionText: "Everyday shirt.",
        status: "ACTIVE",
        tags: ["Accessory", "Sport", "Winter"],
      },
    });

    const mock = new MockAIProvider(() =>
      JSON.stringify({
        ...VALID_PAYLOAD,
        title: "  noop   tee ",
        tags: ["winter", "accessory", "sport"],
        description: "Clear everyday shirt built for daily comfort.",
        fieldExplanations: {
          description: "Expanded the Noop Tee description to be clearer for shoppers.",
        },
      }),
    );

    const res = await generateSuggestionsForProduct(shopAId, noopProduct.id, {
      db,
      provider: mock,
      requestedFields: ["title", "tags", "description"],
    });

    expect(res.skippedNoOpFields.sort()).toEqual(["tags", "title"]);
    expect(res.savedCount).toBe(1);

    const saved = await db.aiSuggestion.findMany({
      where: { shopId: shopAId, productId: noopProduct.id },
    });
    expect(saved).toHaveLength(1);
    expect(saved[0].fieldKey).toBe("description");
    expect(saved[0].explanation).toBe(
      "Expanded the Noop Tee description to be clearer for shoppers.",
    );
  });

  it("blocks cross-shop AI generation", async () => {
    const mock = new MockAIProvider(() => JSON.stringify(VALID_PAYLOAD));
    await expect(
      generateSuggestionsForProduct(shopAId, productBId, {
        db,
        provider: mock,
      }),
    ).rejects.toThrow(/Product not found/);
  });

  it("handles partial failures accurately in batch AI enrichment job", async () => {
    const job = await db.backgroundJob.create({
      data: {
        shopId: shopAId,
        type: "AI_ENRICHMENT",
        status: "QUEUED",
        totalItems: 2,
      },
    });

    const mock = new MockAIProvider(() => JSON.stringify(VALID_PAYLOAD));
    const result = await runAiEnrichmentJob(
      {
        jobId: job.id,
        shopId: shopAId,
        type: "AI_ENRICHMENT",
        options: { productIds: [productAId, productBId] },
      },
      { db, provider: mock },
    );

    expect(result.status).toBe("COMPLETED_WITH_ERRORS");
    expect(result.successItems).toBe(1);
    expect(result.failedItems).toBe(1);
  });
});
