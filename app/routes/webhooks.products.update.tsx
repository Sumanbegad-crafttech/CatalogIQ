import type { ActionFunctionArgs } from "react-router";
import { authenticate, unauthenticated } from "../shopify.server";
import { upsertShop } from "../services/auth.server";
import { fetchSingleProduct } from "../services/shopify.server";
import { upsertShopifyProduct } from "../services/product-sync.server";

/**
 * Webhook: products/update
 * HMAC-verified via `authenticate.webhook(request)`.
 * Fetches fresh GraphQL data for the updated product and upserts idempotently.
 */
export const action = async ({ request }: ActionFunctionArgs) => {
  const { shop, topic, payload } = await authenticate.webhook(request);
  const rawId = (payload as { admin_graphql_api_id?: string; id?: string | number })
    ?.admin_graphql_api_id ?? (payload as { id?: string | number })?.id;

  if (!rawId) {
    return new Response(null, { status: 200 });
  }

  const gid = String(rawId).startsWith("gid://")
    ? String(rawId)
    : `gid://shopify/Product/${rawId}`;

  try {
    const shopRow = await upsertShop(shop);
    const { admin } = await unauthenticated.admin(shop);
    const product = await fetchSingleProduct(admin, gid);
    if (product) {
      await upsertShopifyProduct(shopRow.id, product);
    }
  } catch (err) {
    console.error(
      `[CatalogIQ Webhook] ${topic} failed for ${shop} (${gid}):`,
      err instanceof Error ? err.message : String(err),
    );
  }

  return new Response(null, { status: 200 });
};
