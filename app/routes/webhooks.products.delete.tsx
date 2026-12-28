import type { ActionFunctionArgs } from "react-router";
import { authenticate } from "../shopify.server";
import { upsertShop } from "../services/auth.server";
import { markShopifyProductDeleted } from "../services/product-sync.server";

/**
 * Webhook: products/delete
 * HMAC-verified via `authenticate.webhook(request)`.
 * Soft-deletes the product locally so history stays intact.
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
    await markShopifyProductDeleted(shopRow.id, gid);
  } catch (err) {
    console.error(
      `[CatalogIQ Webhook] ${topic} failed for ${shop} (${gid}):`,
      err instanceof Error ? err.message : String(err),
    );
  }

  return new Response(null, { status: 200 });
};
