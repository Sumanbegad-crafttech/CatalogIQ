import type { ActionFunctionArgs } from "react-router";
import { authenticate } from "../shopify.server";

/**
 * Mandatory Shopify privacy compliance webhook: shop/redact
 *
 * NOTE: This is a Phase 2 stub with HMAC signature verification via
 * `authenticate.webhook(request)`. Full shop data deletion/anonymization
 * will be finalized in Phase 10.
 */
export const action = async ({ request }: ActionFunctionArgs) => {
  const { shop, topic } = await authenticate.webhook(request);

  // STUB (Phase 2): Phase 10 will delete/anonymize all shop-scoped records
  // (products, scans, issues, suggestions, history, sessions, etc.).
  console.log(`Received ${topic} compliance webhook for ${shop} (Phase 2 stub)`);

  return new Response(null, { status: 200 });
};
