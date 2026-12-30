import { useState } from "react";
import type { HeadersFunction, LoaderFunctionArgs } from "react-router";
import { Outlet, useLoaderData, useRouteError } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { AppProvider } from "@shopify/shopify-app-react-router/react";

import { requireShop } from "../services/auth.server";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  await requireShop(request);

  return {
    // eslint-disable-next-line no-undef
    apiKey: process.env.SHOPIFY_API_KEY || "",
    // eslint-disable-next-line no-undef
    supportEmail: process.env.SUPPORT_EMAIL || "support@catalogiq.app",
    // eslint-disable-next-line no-undef
    privacyPolicyUrl:
      // eslint-disable-next-line no-undef
      process.env.PRIVACY_POLICY_URL || "https://catalogiq.app/privacy",
  };
};

export default function App() {
  const { apiKey, supportEmail, privacyPolicyUrl } =
    useLoaderData<typeof loader>();
  const [helpOpen, setHelpOpen] = useState(false);

  return (
    <AppProvider apiKey={apiKey}>
      <s-app-nav>
        <s-link href="/app">Home</s-link>
        <s-link href="/app/products">Products and Issues</s-link>
        <s-link href="/app/suggestions">AI Suggestions</s-link>
        <s-link href="/app/bulk">Bulk Optimization</s-link>
        <s-link href="/app/reports">Reports</s-link>
        <s-link href="/app/settings">Settings</s-link>
      </s-app-nav>
      <div className="ciq-page-wrap">
        <Outlet />
        <footer className="ciq-app-footer">
          <button
            type="button"
            className="ciq-help-toggle"
            aria-expanded={helpOpen}
            onClick={() => setHelpOpen((prev) => !prev)}
          >
            Help
          </button>
          {helpOpen && (
            <div className="ciq-help-popover">
              <span>
                Support:{" "}
                <a href={`mailto:${supportEmail}`}>{supportEmail}</a>
              </span>
              <span>
                <a
                  href={privacyPolicyUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Privacy policy
                </a>
              </span>
            </div>
          )}
        </footer>
      </div>
    </AppProvider>
  );
}

// Shopify needs React Router to catch some thrown responses, so that their headers are included in the response.
export function ErrorBoundary() {
  return boundary.error(useRouteError());
}

export const headers: HeadersFunction = (headersArgs) => {
  return boundary.headers(headersArgs);
};
