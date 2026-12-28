import { describe, expect, it, vi, beforeAll, afterAll } from "vitest";
import db from "../db.server";
import { upsertShop } from "../services/auth.server";
import {
  executeShopifyGraphQL,
  fetchAllProductsPaginated,
  parseBulkProductsJsonl,
  type AdminGraphQLClient,
  type NormalizedShopifyProduct,
} from "../services/shopify.server";
import {
  htmlToPlainText,
  markShopifyProductDeleted,
  upsertShopifyProduct,
} from "../services/product-sync.server";
import { runProductImportJob } from "../../jobs/product-import.job";

function makeJsonResponse(payload: unknown): Response {
  return new Response(JSON.stringify(payload), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
}

function makeRawNode(id: string, title: string) {
  return {
    id,
    title,
    descriptionHtml: `<p>${title} crafted from soft cotton.</p>`,
    status: "ACTIVE",
    handle: title.toLowerCase().replace(/\s+/g, "-"),
    productType: "T-Shirt",
    vendor: "Northline",
    tags: ["cotton", "tee"],
    category: {
      id: "gid://shopify/TaxonomyCategory/aa-1",
      name: "Shirts & Tops",
      fullName: "Apparel & Accessories > Clothing > Shirts & Tops",
    },
    seo: {
      title: `${title} | Northline`,
      description: `Shop ${title}`,
    },
    variants: {
      edges: [
        {
          node: {
            id: `${id}-v1`,
            title: "M / Navy",
            sku: `SKU-${id}`,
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
            alt: `${title} in navy`,
            image: { url: "https://placehold.co/800x1000" },
          },
        },
      ],
    },
    metafields: {
      edges: [
        {
          node: {
            namespace: "custom",
            key: "material",
            value: "cotton",
            type: "single_line_text_field",
          },
        },
      ],
    },
  };
}

describe("Shopify GraphQL client helpers (unit)", () => {
  it("retries with exponential backoff on THROTTLED errors", async () => {
    const waits: number[] = [];
    const sleepFn = async (ms: number) => {
      waits.push(ms);
    };

    const graphql = vi
      .fn()
      .mockResolvedValueOnce(
        makeJsonResponse({
          errors: [
            { message: "Throttled", extensions: { code: "THROTTLED" } },
          ],
        }),
      )
      .mockResolvedValueOnce(
        makeJsonResponse({
          errors: [
            { message: "Throttled", extensions: { code: "THROTTLED" } },
          ],
        }),
      )
      .mockResolvedValueOnce(
        makeJsonResponse({
          data: { productsCount: { count: 25 } },
          extensions: {
            cost: {
              throttleStatus: {
                currentlyAvailable: 1900,
                restoreRate: 100,
              },
            },
          },
        }),
      );

    const admin: AdminGraphQLClient = { graphql };
    const result = await executeShopifyGraphQL<{
      productsCount: { count: number };
    }>(admin, "query { productsCount { count } }", {
      baseBackoffMs: 100,
      sleepFn,
    });

    expect(graphql).toHaveBeenCalledTimes(3);
    expect(waits).toEqual([100, 200]);
    expect(result.data?.productsCount.count).toBe(25);
  });

  it("fetches multiple cursor pages and preserves partial results on error", async () => {
    const graphql = vi
      .fn()
      .mockResolvedValueOnce(
        makeJsonResponse({
          data: {
            products: {
              pageInfo: { hasNextPage: true, endCursor: "cursor-1" },
              edges: [{ node: makeRawNode("gid://shopify/Product/1", "Tee 1") }],
            },
          },
        }),
      )
      .mockResolvedValueOnce(
        makeJsonResponse({
          data: {
            products: {
              pageInfo: { hasNextPage: true, endCursor: "cursor-2" },
              edges: [{ node: makeRawNode("gid://shopify/Product/2", "Tee 2") }],
            },
          },
        }),
      )
      .mockResolvedValueOnce(
        makeJsonResponse({
          errors: [{ message: "Internal error on page 3" }],
        }),
      );

    const admin: AdminGraphQLClient = { graphql };
    const res = await fetchAllProductsPaginated(admin, {
      pageSize: 1,
      sleepFn: async () => {},
    });

    expect(res.pagesFetched).toBe(2);
    expect(res.products).toHaveLength(2);
    expect(res.errors).toEqual(["Internal error on page 3"]);
    expect(res.products[0].category).toBe(
      "Apparel & Accessories > Clothing > Shirts & Tops",
    );
  });

  it("parses Shopify Bulk Operation JSONL and flags malformed lines", () => {
    const jsonl = [
      JSON.stringify({
        id: "gid://shopify/Product/10",
        title: "Linen Shirt",
        status: "ACTIVE",
        tags: ["linen", "shirt"],
        category: { fullName: "Apparel > Shirts" },
        seo: { title: "Linen Shirt SEO", description: "Soft linen shirt" },
      }),
      JSON.stringify({
        id: "gid://shopify/ProductVariant/101",
        __parentId: "gid://shopify/Product/10",
        sku: "LN-01",
        price: "59.00",
        selectedOptions: [{ name: "Size", value: "L" }],
      }),
      JSON.stringify({
        id: "gid://shopify/MediaImage/102",
        __parentId: "gid://shopify/Product/10",
        __typename: "MediaImage",
        alt: "Linen shirt front",
        image: { url: "https://placehold.co/800x1000" },
      }),
      JSON.stringify({
        id: "gid://shopify/Metafield/103",
        __parentId: "gid://shopify/Product/10",
        namespace: "custom",
        key: "fit",
        value: "relaxed",
        type: "single_line_text_field",
      }),
      "{not-valid-json",
    ].join("\n");

    const parsed = parseBulkProductsJsonl(jsonl);
    expect(parsed.products).toHaveLength(1);
    expect(parsed.products[0].variants).toHaveLength(1);
    expect(parsed.products[0].images).toHaveLength(1);
    expect(parsed.products[0].metafields).toHaveLength(1);
    expect(parsed.products[0].seoTitle).toBe("Linen Shirt SEO");
    expect(parsed.errors).toEqual(["Invalid JSONL at line 5"]);
  });

  it("strips HTML tags cleanly for text checks", () => {
    expect(htmlToPlainText("<p>Hello <b>world</b>&nbsp;test</p>")).toBe(
      "Hello world test",
    );
    expect(htmlToPlainText(null)).toBe("");
  });
});

describe("Product sync idempotency & import job progress (PostgreSQL integration)", () => {
  const TEST_DOMAIN = "catalogiq-phase3-sync-test.myshopify.com";
  let shopId = "";

  const sampleProduct: NormalizedShopifyProduct = {
    shopifyProductId: "gid://shopify/Product/9001",
    title: "Organic Cotton Crew Tee",
    descriptionHtml: "<p>Soft 100% organic cotton tee.</p>",
    status: "ACTIVE",
    handle: "organic-cotton-crew-tee",
    productType: "T-Shirt",
    category: "Apparel & Accessories > Clothing > Shirts & Tops",
    vendor: "Northline",
    tags: ["cotton", "tee"],
    seoTitle: "Organic Cotton Crew Tee",
    seoDescription: "Soft cotton crew tee.",
    variants: [
      {
        shopifyVariantId: "gid://shopify/ProductVariant/9001-1",
        title: "M / Navy",
        sku: "OCT-M-NVY",
        barcode: null,
        price: "29.00",
        selectedOptions: [
          { name: "Size", value: "M" },
          { name: "Color", value: "Navy" },
        ],
      },
    ],
    images: [
      {
        shopifyImageId: "gid://shopify/MediaImage/9001-img1",
        url: "https://placehold.co/800x1000",
        altText: "Navy cotton tee",
        position: 0,
      },
    ],
    metafields: [],
  };

  beforeAll(async () => {
    await db.shop.deleteMany({ where: { shopDomain: TEST_DOMAIN } });
    const shop = await upsertShop(TEST_DOMAIN);
    shopId = shop.id;
  });

  afterAll(async () => {
    await db.shop.deleteMany({ where: { shopDomain: TEST_DOMAIN } });
    await db.$disconnect();
  });

  it("upserts the same product twice without creating duplicates", async () => {
    await upsertShopifyProduct(shopId, sampleProduct, db);
    await upsertShopifyProduct(
      shopId,
      { ...sampleProduct, title: "Organic Cotton Crew Tee Updated" },
      db,
    );

    const products = await db.product.findMany({ where: { shopId } });
    const variants = await db.productVariant.findMany({ where: { shopId } });
    const images = await db.productImage.findMany({ where: { shopId } });

    expect(products).toHaveLength(1);
    expect(products[0].title).toBe("Organic Cotton Crew Tee Updated");
    expect(products[0].descriptionText).toBe("Soft 100% organic cotton tee.");
    expect(variants).toHaveLength(1);
    expect(images).toHaveLength(1);
  });

  it("soft-deletes product locally when deleted webhook fires", async () => {
    await markShopifyProductDeleted(shopId, sampleProduct.shopifyProductId, db);
    const active = await db.product.findMany({
      where: { shopId, deletedAt: null },
    });
    expect(active).toHaveLength(0);
  });

  it("updates BackgroundJob progress accurately during import job", async () => {
    const job = await db.backgroundJob.create({
      data: {
        shopId,
        type: "PRODUCT_IMPORT",
        status: "QUEUED",
      },
    });

    const mockAdmin: AdminGraphQLClient = {
      graphql: vi
        .fn()
        .mockResolvedValueOnce(
          makeJsonResponse({ data: { productsCount: { count: 2 } } }),
        )
        .mockResolvedValueOnce(
          makeJsonResponse({
            data: {
              products: {
                pageInfo: { hasNextPage: false, endCursor: null },
                edges: [
                  { node: makeRawNode("gid://shopify/Product/9101", "Shirt A") },
                  { node: makeRawNode("gid://shopify/Product/9102", "Shirt B") },
                ],
              },
            },
          }),
        ),
    };

    const result = await runProductImportJob(
      { jobId: job.id, shopId, type: "PRODUCT_IMPORT" },
      {
        db,
        getAdminClient: async () => mockAdmin,
      },
    );

    expect(result.status).toBe("COMPLETED");
    expect(result.mode).toBe("paginated");
    expect(result.successItems).toBe(2);
    expect(result.failedItems).toBe(0);

    const savedJob = await db.backgroundJob.findUnique({
      where: { id: job.id },
    });
    expect(savedJob?.status).toBe("COMPLETED");
    expect(savedJob?.processedItems).toBe(2);
    expect(savedJob?.successItems).toBe(2);
    expect(savedJob?.completedAt).not.toBeNull();
  });
});
