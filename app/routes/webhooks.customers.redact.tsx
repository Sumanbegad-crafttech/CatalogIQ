import type { ActionFunctionArgs } from "react-router";
import { authenticate } from "../shopify.server";
import { handleCustomerRedact } from "../services/privacy.server";

/**
 * Mandatory Shopify privacy compliance webhook: customers/redact
 * HMAC-verified via `authenticate.webhook(request)`.
 */
export const action = async ({ request }: ActionFunctionArgs) => {
  const { shop } = await authenticate.webhook(request);
  await handleCustomerRedact(shop);
  return new Response(null, { status: 200 });
};
