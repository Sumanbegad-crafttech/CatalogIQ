import type { ActionFunctionArgs } from "react-router";
import { authenticate } from "../shopify.server";
import { redactShopData } from "../services/privacy.server";

/**
 * Mandatory Shopify privacy compliance webhook: shop/redact
 * HMAC-verified via `authenticate.webhook(request)`.
 * Deletes all shop records and sessions per Shopify privacy policy.
 */
export const action = async ({ request }: ActionFunctionArgs) => {
  const { shop } = await authenticate.webhook(request);
  await redactShopData(shop);
  return new Response(null, { status: 200 });
};
