import type { ActionFunctionArgs } from "react-router";
import { authenticate } from "../shopify.server";
import { handleCustomerDataRequest } from "../services/privacy.server";

/**
 * Mandatory Shopify privacy compliance webhook: customers/data_request
 * HMAC-verified via `authenticate.webhook(request)`.
 */
export const action = async ({ request }: ActionFunctionArgs) => {
  const { shop } = await authenticate.webhook(request);
  await handleCustomerDataRequest(shop);
  return new Response(null, { status: 200 });
};
