import type { HeadersFunction, LoaderFunctionArgs } from "react-router";
import { requireShop } from "../services/auth.server";
import { boundary } from "@shopify/shopify-app-react-router/server";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { shop } = await requireShop(request);

  return { shopDomain: shop.shopDomain };
};

export default function Index() {
  return (
    <s-page heading="CatalogIQ">
      <s-section heading="Make Every Product Store-Ready">
        <s-paragraph>
          Welcome to CatalogIQ — your product data quality and optimization
          workspace for Shopify fashion and apparel stores.
        </s-paragraph>
        <s-paragraph>
          <strong>Setup in progress:</strong> This is the Phase 1 foundation.
          Product import, deterministic catalog audits, AI enrichment drafts,
          merchant review workflows, bulk optimization, and health reports will
          be enabled in upcoming phases.
        </s-paragraph>
      </s-section>

      <s-section slot="aside" heading="Planned MVP Modules">
        <s-unordered-list>
          <s-list-item>Product Catalog Dashboard</s-list-item>
          <s-list-item>Product Data Audit</s-list-item>
          <s-list-item>AI Product Enrichment</s-list-item>
          <s-list-item>Review and Approval</s-list-item>
          <s-list-item>Bulk Product Optimization</s-list-item>
          <s-list-item>Catalog Health Reports</s-list-item>
        </s-unordered-list>
      </s-section>
    </s-page>
  );
}

export const headers: HeadersFunction = (headersArgs) => {
  return boundary.headers(headersArgs);
};
