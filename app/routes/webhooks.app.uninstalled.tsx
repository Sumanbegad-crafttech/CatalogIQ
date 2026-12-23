import type { ActionFunctionArgs } from "react-router";
import { authenticate } from "../shopify.server";
import db from "../db.server";
import { markShopUninstalled } from "../services/auth.server";

export const action = async ({ request }: ActionFunctionArgs) => {
  const { shop, session, topic } = await authenticate.webhook(request);

  console.log(`Received ${topic} webhook for ${shop}`);

  // Webhook requests can trigger multiple times and after an app has already been uninstalled.
  // Mark shop as inactive/uninstalled (full data deletion is finalized in Phase 10).
  await markShopUninstalled(shop);

  if (session) {
    await db.session.deleteMany({ where: { shop } });
  }

  return new Response();
};
