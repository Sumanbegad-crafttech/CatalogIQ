import type { HeadersFunction, LoaderFunctionArgs } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { requireShop } from "../services/auth.server";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  await requireShop(request);
  return null;
};

export default function SuggestionsComingSoon() {
  return (
    <s-page heading="AI Suggestions">
      <s-section heading="Coming soon">
        <s-paragraph>
          Evidence-aware AI enrichment suggestions (Phase 6) and the side-by-side
          merchant review &amp; approval workflow (Phase 7) will appear here.
        </s-paragraph>
        <s-paragraph>
          AI suggestions are never published to Shopify without your explicit
          approval.
        </s-paragraph>
      </s-section>
    </s-page>
  );
}

export const headers: HeadersFunction = (headersArgs) => {
  return boundary.headers(headersArgs);
};
