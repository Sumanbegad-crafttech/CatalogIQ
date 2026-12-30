import type { HeadersFunction, LoaderFunctionArgs } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { requireShop } from "../services/auth.server";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  await requireShop(request);
  return null;
};

export default function ReportsComingSoon() {
  return (
    <s-page heading="Reports">
      <s-section heading="Coming soon">
        <s-paragraph>
          Catalog health trends, issues resolved over time, and update history
          reports will be enabled in Phase 9.
        </s-paragraph>
      </s-section>
    </s-page>
  );
}

export const headers: HeadersFunction = (headersArgs) => {
  return boundary.headers(headersArgs);
};
