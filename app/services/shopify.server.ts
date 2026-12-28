/**
 * Server-side Shopify Admin GraphQL client for CatalogIQ.
 * API Version: 2026-10 (aligned with shopify.server.ts, .graphqlrc.ts, shopify.app.toml).
 *
 * Uses `category { id name fullName }` (TaxonomyCategory, replacing deprecated `productCategory`),
 * `media` with `... on MediaImage` for image URLs and alt text, and `selectedOptions` on variants.
 */

export const BULK_IMPORT_THRESHOLD = 250;
const DEFAULT_PAGE_SIZE = 50;
const MAX_THROTTLE_RETRIES = 4;
const BASE_BACKOFF_MS = 1000;

export interface AdminGraphQLClient {
  graphql(
    query: string,
    options?: { variables?: Record<string, unknown> },
  ): Promise<Response>;
}

export interface NormalizedShopifyVariant {
  shopifyVariantId: string;
  title: string | null;
  sku: string | null;
  barcode: string | null;
  price: string | null;
  selectedOptions: Array<{ name: string; value: string }>;
}

export interface NormalizedShopifyImage {
  shopifyImageId: string;
  url: string | null;
  altText: string | null;
  position: number;
}

export interface NormalizedShopifyMetafield {
  namespace: string;
  key: string;
  value: string;
  type: string;
}

export interface NormalizedShopifyProduct {
  shopifyProductId: string;
  title: string;
  descriptionHtml: string | null;
  status: string;
  handle: string | null;
  productType: string | null;
  category: string | null;
  vendor: string | null;
  tags: string[];
  seoTitle: string | null;
  seoDescription: string | null;
  variants: NormalizedShopifyVariant[];
  images: NormalizedShopifyImage[];
  metafields: NormalizedShopifyMetafield[];
}

export interface GraphQLCostExtension {
  requestedQueryCost?: number;
  actualQueryCost?: number;
  throttleStatus?: {
    maximumAvailable?: number;
    currentlyAvailable?: number;
    restoreRate?: number;
  };
}

export interface GraphQLResponseBody<TData = unknown> {
  data?: TData;
  errors?: Array<{
    message: string;
    extensions?: { code?: string };
  }>;
  extensions?: {
    cost?: GraphQLCostExtension;
  };
}

export const PRODUCTS_PAGE_QUERY = `#graphql
  query CatalogIQProductsPage($first: Int!, $after: String) {
    products(first: $first, after: $after) {
      pageInfo {
        hasNextPage
        endCursor
      }
      edges {
        node {
          id
          title
          descriptionHtml
          status
          handle
          productType
          vendor
          tags
          category {
            id
            name
            fullName
          }
          seo {
            title
            description
          }
          variants(first: 100) {
            edges {
              node {
                id
                title
                sku
                barcode
                price
                selectedOptions {
                  name
                  value
                }
              }
            }
          }
          media(first: 20) {
            edges {
              node {
                ... on MediaImage {
                  id
                  alt
                  image {
                    url
                  }
                }
              }
            }
          }
          metafields(first: 25) {
            edges {
              node {
                namespace
                key
                value
                type
              }
            }
          }
        }
      }
    }
  }
`;

export const SINGLE_PRODUCT_QUERY = `#graphql
  query CatalogIQSingleProduct($id: ID!) {
    product(id: $id) {
      id
      title
      descriptionHtml
      status
      handle
      productType
      vendor
      tags
      category {
        id
        name
        fullName
      }
      seo {
        title
        description
      }
      variants(first: 100) {
        edges {
          node {
            id
            title
            sku
            barcode
            price
            selectedOptions {
              name
              value
            }
          }
        }
      }
      media(first: 20) {
        edges {
          node {
            ... on MediaImage {
              id
              alt
              image {
                url
              }
            }
          }
        }
      }
      metafields(first: 25) {
        edges {
          node {
            namespace
            key
            value
            type
          }
        }
      }
    }
  }
`;

export const PRODUCTS_COUNT_QUERY = `#graphql
  query CatalogIQProductsCount {
    productsCount {
      count
    }
  }
`;

export const BULK_PRODUCTS_QUERY = `{
  products {
    edges {
      node {
        id
        title
        descriptionHtml
        status
        handle
        productType
        vendor
        tags
        category {
          id
          name
          fullName
        }
        seo {
          title
          description
        }
        variants {
          edges {
            node {
              id
              title
              sku
              barcode
              price
              selectedOptions {
                name
                value
              }
            }
          }
        }
        media {
          edges {
            node {
              __typename
              ... on MediaImage {
                id
                alt
                image {
                  url
                }
              }
            }
          }
        }
        metafields {
          edges {
            node {
              namespace
              key
              value
              type
            }
          }
        }
      }
    }
  }
}`;

export const START_BULK_OPERATION_MUTATION = `#graphql
  mutation CatalogIQStartBulkImport($query: String!) {
    bulkOperationRunQuery(query: $query) {
      bulkOperation {
        id
        status
      }
      userErrors {
        field
        message
      }
    }
  }
`;

export const POLL_BULK_OPERATION_QUERY = `#graphql
  query CatalogIQBulkOperationStatus($id: ID!) {
    node(id: $id) {
      ... on BulkOperation {
        id
        status
        errorCode
        objectCount
        url
      }
    }
  }
`;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isThrottled(body: GraphQLResponseBody): boolean {
  return Boolean(
    body.errors?.some(
      (err) =>
        err.extensions?.code === "THROTTLED" ||
        err.message.toLowerCase().includes("throttled"),
    ),
  );
}

export interface ExecuteGraphQLOptions {
  variables?: Record<string, unknown>;
  maxRetries?: number;
  baseBackoffMs?: number;
  sleepFn?: (ms: number) => Promise<void>;
}

/**
 * Executes a Shopify Admin GraphQL operation with throttle detection,
 * cost-aware backoff, and exponential retries on THROTTLED errors.
 */
export async function executeShopifyGraphQL<TData>(
  admin: AdminGraphQLClient,
  query: string,
  options: ExecuteGraphQLOptions = {},
): Promise<GraphQLResponseBody<TData>> {
  const maxRetries = options.maxRetries ?? MAX_THROTTLE_RETRIES;
  const baseBackoffMs = options.baseBackoffMs ?? BASE_BACKOFF_MS;
  const wait = options.sleepFn ?? sleep;

  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    const response = await admin.graphql(query, {
      variables: options.variables,
    });
    const body = (await response.json()) as GraphQLResponseBody<TData>;

    if (isThrottled(body) && attempt < maxRetries) {
      const retryDelay = baseBackoffMs * Math.pow(2, attempt);
      await wait(retryDelay);
      continue;
    }

    // Gentle proactive pause when remaining bucket drops low
    const throttleStatus = body.extensions?.cost?.throttleStatus;
    if (
      throttleStatus?.currentlyAvailable !== undefined &&
      throttleStatus.restoreRate &&
      throttleStatus.currentlyAvailable < 150 &&
      !isThrottled(body)
    ) {
      const needed = 150 - throttleStatus.currentlyAvailable;
      const waitMs = Math.min(
        Math.ceil((needed / throttleStatus.restoreRate) * 1000),
        2000,
      );
      if (waitMs > 0) {
        await wait(waitMs);
      }
    }

    return body;
  }

  throw new Error("Exhausted Shopify GraphQL throttle retries.");
}

interface RawProductNode {
  id: string;
  title: string;
  descriptionHtml?: string | null;
  status?: string | null;
  handle?: string | null;
  productType?: string | null;
  vendor?: string | null;
  tags?: string[] | null;
  category?: { id?: string; name?: string; fullName?: string | null } | null;
  seo?: { title?: string | null; description?: string | null } | null;
  variants?: {
    edges?: Array<{
      node: {
        id: string;
        title?: string | null;
        sku?: string | null;
        barcode?: string | null;
        price?: string | null;
        selectedOptions?: Array<{ name: string; value: string }>;
      };
    }>;
  };
  media?: {
    edges?: Array<{
      node: {
        id?: string;
        alt?: string | null;
        image?: { url?: string | null } | null;
      };
    }>;
  };
  metafields?: {
    edges?: Array<{
      node: {
        namespace: string;
        key: string;
        value: string;
        type: string;
      };
    }>;
  };
}

export function normalizeProductNode(
  node: RawProductNode,
): NormalizedShopifyProduct {
  const images: NormalizedShopifyImage[] = [];
  let pos = 0;
  for (const edge of node.media?.edges ?? []) {
    if (edge.node?.id) {
      images.push({
        shopifyImageId: edge.node.id,
        url: edge.node.image?.url ?? null,
        altText: edge.node.alt ?? null,
        position: pos,
      });
      pos += 1;
    }
  }

  const variants: NormalizedShopifyVariant[] = (
    node.variants?.edges ?? []
  ).map(({ node: v }) => ({
    shopifyVariantId: v.id,
    title: v.title ?? null,
    sku: v.sku ?? null,
    barcode: v.barcode ?? null,
    price: v.price ?? null,
    selectedOptions: v.selectedOptions ?? [],
  }));

  const metafields: NormalizedShopifyMetafield[] = (
    node.metafields?.edges ?? []
  ).map(({ node: m }) => ({
    namespace: m.namespace,
    key: m.key,
    value: m.value,
    type: m.type,
  }));

  return {
    shopifyProductId: node.id,
    title: node.title,
    descriptionHtml: node.descriptionHtml ?? null,
    status: node.status ?? "ACTIVE",
    handle: node.handle ?? null,
    productType: node.productType || null,
    category: node.category?.fullName ?? node.category?.name ?? null,
    vendor: node.vendor || null,
    tags: Array.isArray(node.tags) ? node.tags : [],
    seoTitle: node.seo?.title || null,
    seoDescription: node.seo?.description || null,
    variants,
    images,
    metafields,
  };
}

export async function fetchProductsCount(
  admin: AdminGraphQLClient,
): Promise<number> {
  const body = await executeShopifyGraphQL<{
    productsCount?: { count?: number };
  }>(admin, PRODUCTS_COUNT_QUERY);

  if (body.errors?.length) {
    throw new Error(
      `Failed to fetch product count: ${body.errors.map((e) => e.message).join("; ")}`,
    );
  }

  return body.data?.productsCount?.count ?? 0;
}

export async function fetchSingleProduct(
  admin: AdminGraphQLClient,
  shopifyProductId: string,
): Promise<NormalizedShopifyProduct | null> {
  const body = await executeShopifyGraphQL<{
    product?: RawProductNode | null;
  }>(admin, SINGLE_PRODUCT_QUERY, {
    variables: { id: shopifyProductId },
  });

  if (body.errors?.length) {
    throw new Error(
      `Failed to fetch product ${shopifyProductId}: ${body.errors.map((e) => e.message).join("; ")}`,
    );
  }

  if (!body.data?.product) {
    return null;
  }

  return normalizeProductNode(body.data.product);
}

export interface PaginatedFetchResult {
  products: NormalizedShopifyProduct[];
  errors: string[];
  pagesFetched: number;
}

/**
 * Fetches all products using cursor-based GraphQL pagination.
 * Keeps partial results if a later page fails rather than discarding earlier pages.
 */
export async function fetchAllProductsPaginated(
  admin: AdminGraphQLClient,
  options: {
    pageSize?: number;
    maxPages?: number;
    onPage?: (pageProducts: NormalizedShopifyProduct[], pageNumber: number) => Promise<void> | void;
    sleepFn?: (ms: number) => Promise<void>;
  } = {},
): Promise<PaginatedFetchResult> {
  const pageSize = options.pageSize ?? DEFAULT_PAGE_SIZE;
  const maxPages = options.maxPages ?? 500;
  const products: NormalizedShopifyProduct[] = [];
  const errors: string[] = [];

  let cursor: string | null = null;
  let pagesFetched = 0;

  while (pagesFetched < maxPages) {
    const body: GraphQLResponseBody<{
      products?: {
        pageInfo?: { hasNextPage: boolean; endCursor: string | null };
        edges?: Array<{ node: RawProductNode }>;
      };
    }> = await executeShopifyGraphQL(admin, PRODUCTS_PAGE_QUERY, {
      variables: { first: pageSize, after: cursor },
      sleepFn: options.sleepFn,
    });

    if (body.errors?.length) {
      errors.push(body.errors.map((e) => e.message).join("; "));
      break;
    }

    const edges = body.data?.products?.edges ?? [];
    const pageProducts = edges.map((e) => normalizeProductNode(e.node));
    products.push(...pageProducts);
    pagesFetched += 1;

    if (options.onPage) {
      await options.onPage(pageProducts, pagesFetched);
    }

    const pageInfo = body.data?.products?.pageInfo;
    if (!pageInfo?.hasNextPage || !pageInfo.endCursor) {
      break;
    }
    cursor = pageInfo.endCursor;
  }

  return { products, errors, pagesFetched };
}

/**
 * Parses Shopify Bulk Operation JSONL output into NormalizedShopifyProduct records.
 * Re-attaches child ProductVariant, MediaImage, and Metafield lines via `__parentId`.
 */
export function parseBulkProductsJsonl(jsonlText: string): {
  products: NormalizedShopifyProduct[];
  errors: string[];
} {
  const productMap = new Map<string, NormalizedShopifyProduct>();
  const errors: string[] = [];

  const lines = jsonlText.split(/\r?\n/);

  for (let i = 0; i < lines.length; i += 1) {
    const rawLine = lines[i]?.trim();
    if (!rawLine) continue;

    let obj: Record<string, unknown>;
    try {
      obj = JSON.parse(rawLine) as Record<string, unknown>;
    } catch {
      errors.push(`Invalid JSONL at line ${i + 1}`);
      continue;
    }

    const id = typeof obj.id === "string" ? obj.id : "";
    const parentId =
      typeof obj.__parentId === "string" ? obj.__parentId : undefined;

    if (!parentId && id.startsWith("gid://shopify/Product/")) {
      productMap.set(id, {
        shopifyProductId: id,
        title: String(obj.title ?? ""),
        descriptionHtml:
          typeof obj.descriptionHtml === "string" ? obj.descriptionHtml : null,
        status: typeof obj.status === "string" ? obj.status : "ACTIVE",
        handle: typeof obj.handle === "string" ? obj.handle : null,
        productType:
          typeof obj.productType === "string" && obj.productType
            ? obj.productType
            : null,
        category:
          (obj.category as { fullName?: string; name?: string } | null)
            ?.fullName ??
          (obj.category as { name?: string } | null)?.name ??
          null,
        vendor:
          typeof obj.vendor === "string" && obj.vendor ? obj.vendor : null,
        tags: Array.isArray(obj.tags) ? (obj.tags as string[]) : [],
        seoTitle:
          (obj.seo as { title?: string | null } | null)?.title || null,
        seoDescription:
          (obj.seo as { description?: string | null } | null)?.description ||
          null,
        variants: [],
        images: [],
        metafields: [],
      });
      continue;
    }

    if (!parentId) continue;
    const parent = productMap.get(parentId);
    if (!parent) continue;

    if (id.startsWith("gid://shopify/ProductVariant/")) {
      parent.variants.push({
        shopifyVariantId: id,
        title: typeof obj.title === "string" ? obj.title : null,
        sku: typeof obj.sku === "string" ? obj.sku : null,
        barcode: typeof obj.barcode === "string" ? obj.barcode : null,
        price: typeof obj.price === "string" ? obj.price : null,
        selectedOptions: Array.isArray(obj.selectedOptions)
          ? (obj.selectedOptions as Array<{ name: string; value: string }>)
          : [],
      });
    } else if (
      obj.__typename === "MediaImage" ||
      id.startsWith("gid://shopify/MediaImage/")
    ) {
      parent.images.push({
        shopifyImageId: id,
        url: (obj.image as { url?: string | null } | null)?.url ?? null,
        altText: typeof obj.alt === "string" ? obj.alt : null,
        position: parent.images.length,
      });
    } else if (id.startsWith("gid://shopify/Metafield/")) {
      parent.metafields.push({
        namespace: String(obj.namespace ?? ""),
        key: String(obj.key ?? ""),
        value: String(obj.value ?? ""),
        type: String(obj.type ?? ""),
      });
    }
  }

  return { products: Array.from(productMap.values()), errors };
}

/**
 * Starts and polls a Shopify Bulk Operation query, then downloads and parses JSONL.
 */
export async function fetchAllProductsBulk(
  admin: AdminGraphQLClient,
  options: {
    pollIntervalMs?: number;
    maxPolls?: number;
    fetchFn?: typeof fetch;
    sleepFn?: (ms: number) => Promise<void>;
  } = {},
): Promise<{ products: NormalizedShopifyProduct[]; errors: string[] }> {
  const pollIntervalMs = options.pollIntervalMs ?? 2000;
  const maxPolls = options.maxPolls ?? 90;
  const doFetch = options.fetchFn ?? fetch;
  const wait = options.sleepFn ?? sleep;

  const startRes = await executeShopifyGraphQL<{
    bulkOperationRunQuery?: {
      bulkOperation?: { id: string; status: string } | null;
      userErrors?: Array<{ field?: string[]; message: string }>;
    };
  }>(admin, START_BULK_OPERATION_MUTATION, {
    variables: { query: BULK_PRODUCTS_QUERY },
  });

  if (startRes.errors?.length) {
    throw new Error(
      `Bulk operation GraphQL error: ${startRes.errors.map((e) => e.message).join("; ")}`,
    );
  }

  const userErrors =
    startRes.data?.bulkOperationRunQuery?.userErrors ?? [];
  if (userErrors.length > 0) {
    throw new Error(
      `Bulk operation userError: ${userErrors.map((e) => e.message).join("; ")}`,
    );
  }

  const opId = startRes.data?.bulkOperationRunQuery?.bulkOperation?.id;
  if (!opId) {
    throw new Error("Bulk operation did not return an operation ID.");
  }

  for (let i = 0; i < maxPolls; i += 1) {
    await wait(pollIntervalMs);
    const pollRes = await executeShopifyGraphQL<{
      node?: {
        id: string;
        status: string;
        errorCode?: string | null;
        url?: string | null;
      } | null;
    }>(admin, POLL_BULK_OPERATION_QUERY, {
      variables: { id: opId },
    });

    const node = pollRes.data?.node;
    if (!node) continue;

    if (node.status === "COMPLETED") {
      if (!node.url) {
        return { products: [], errors: [] };
      }
      const fileResponse = await doFetch(node.url);
      if (!fileResponse.ok) {
        throw new Error(
          `Failed to download bulk JSONL: HTTP ${fileResponse.status}`,
        );
      }
      const jsonlText = await fileResponse.text();
      return parseBulkProductsJsonl(jsonlText);
    }

    if (
      node.status === "FAILED" ||
      node.status === "CANCELED" ||
      node.status === "EXPIRED"
    ) {
      throw new Error(
        `Bulk operation ended with status ${node.status}${node.errorCode ? ` (${node.errorCode})` : ""}`,
      );
    }
  }

  throw new Error("Bulk operation timed out while polling.");
}
