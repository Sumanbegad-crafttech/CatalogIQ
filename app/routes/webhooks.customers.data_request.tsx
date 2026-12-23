import type { ActionFunctionArgs } from "react-router";
import { authenticate } from "../shopify.server";

/**
 * Mandatory Shopify privacy compliance webhook: customers/data_request
 *
 * NOTE: This is a Phase 2 stub with HMAC signature verification via
 * `authenticate.webhook(request)`. Full compliance handling will be
 * finalized in Phase 10.
 */
export const action = async ({ request }: ActionFunctionArgs) => {
  const { shop, topic } = await authenticate.webhook(request);

  // STUB (Phase 2): CatalogIQ does not store customer personal data in MVP.
  // Phase 10 will verify all tables and finalize compliance logging/response.
  console.log(`Received ${topic} compliance webhook for ${shop} (Phase 2 stub)`);

  return new Response(null, { status: 200 });
};
