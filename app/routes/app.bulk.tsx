import type { HeadersFunction, LoaderFunctionArgs } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { requireShop } from "../services/auth.server";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  await requireShop(request);
  return null;
};

export default function BulkComingSoon() {
  return (
    <s-page heading="Bulk Optimization">
      <s-section heading="Coming soon">
        <s-paragraph>
          Batch product selection, preview, approval, and safe background Shopify
          updates will be enabled in Phase 8.
        </s-paragraph>
      </s-section>
    </s-page>
  );
}

export const headers: HeadersFunction = (headersArgs) => {
  return boundary.headers(headersArgs);
};
