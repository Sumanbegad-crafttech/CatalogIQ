import type {
  ActionFunctionArgs,
  HeadersFunction,
  LoaderFunctionArgs,
} from "react-router";
import { Form, useActionData, useLoaderData } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";
import db from "../db.server";
import { requireShop } from "../services/auth.server";
import {
  PLAN_LIST,
  getShopBillingState,
  setShopPlanTestMode,
  type PlanId,
} from "../services/billing.server";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { shop } = await requireShop(request);
  const [billing, latestImport] = await Promise.all([
    getShopBillingState(shop.id),
    db.backgroundJob.findFirst({
      where: { shopId: shop.id, type: "PRODUCT_IMPORT" },
      orderBy: { createdAt: "desc" },
    }),
  ]);

  return {
    shop: {
      domain: shop.shopDomain,
      catalogType: shop.catalogType,
      isActive: shop.isActive,
      installedAt: shop.installedAt.toISOString(),
    },
    lastSync: latestImport
      ? {
          status: latestImport.status,
          completedAt: latestImport.completedAt?.toISOString() ?? null,
          processedItems: latestImport.processedItems,
        }
      : null,
    billing: {
      plan: billing.plan,
      status: billing.subscriptionStatus,
      isTest: billing.isTest,
      periodStart: billing.periodStart.toISOString(),
      usage: billing.usage,
    },
    plans: PLAN_LIST,
  };
};

export const action = async ({ request }: ActionFunctionArgs) => {
  const { shop } = await requireShop(request);
  const formData = await request.formData();
  const intent = String(formData.get("intent") ?? "");

  if (intent === "update_rules") {
    const catalogType = String(formData.get("catalogType") ?? "fashion");
    await db.shop.update({
      where: { id: shop.id },
      data: { catalogType: catalogType === "general" ? "general" : "fashion" },
    });
    return { ok: true, message: "Catalog settings saved." };
  }

  if (intent === "change_plan") {
    const planId = String(formData.get("planId") ?? "FREE") as PlanId;
    await setShopPlanTestMode(shop.id, planId);
    return {
      ok: true,
      message: `Switched to ${planId} plan (dev/test mode).`,
    };
  }

  return { ok: false, message: "Unknown settings action." };
};

export default function SettingsPage() {
  const { shop, lastSync, billing, plans } = useLoaderData<typeof loader>();
  const actionData = useActionData<typeof action>();

  return (
    <s-page heading="Settings & Billing">
      {actionData?.message && (
        <s-section>
          <s-box padding="base" borderWidth="base" borderRadius="base" background="subdued">
            <s-paragraph>
              <strong>{actionData.ok ? "Saved:" : "Error:"}</strong>{" "}
              {actionData.message}
            </s-paragraph>
          </s-box>
        </s-section>
      )}

      <s-section heading="Store & Sync Status">
        <s-paragraph>
          <strong>Store Domain:</strong> {shop.domain}
        </s-paragraph>
        <s-paragraph>
          <strong>Status:</strong> {shop.isActive ? "Active" : "Inactive"} ·{" "}
          <strong>Installed:</strong>{" "}
          {new Date(shop.installedAt).toLocaleDateString()}
        </s-paragraph>
        <s-paragraph>
          <strong>Last Product Sync:</strong>{" "}
          {lastSync
            ? `${lastSync.status} (${lastSync.processedItems} products${lastSync.completedAt ? `, ${new Date(lastSync.completedAt).toLocaleString()}` : ""})`
            : "Never synced"}
        </s-paragraph>
      </s-section>

      <s-section heading="Catalog Rules Configuration">
        <Form method="post" style={{ display: "flex", gap: "10px", alignItems: "center", flexWrap: "wrap" }}>
          <input type="hidden" name="intent" value="update_rules" />
          <label htmlFor="settings-catalog-type" style={{ fontSize: "13px", fontWeight: 500 }}>
            Catalog type:
          </label>
          <select
            id="settings-catalog-type"
            name="catalogType"
            defaultValue={shop.catalogType}
            style={{ padding: "7px 10px", borderRadius: "6px", border: "1px solid #c9cccf" }}
          >
            <option value="fashion">Fashion &amp; Apparel (full apparel rules)</option>
            <option value="general">General Catalog (common rules only)</option>
          </select>
          <button
            type="submit"
            style={{
              padding: "7px 14px",
              borderRadius: "6px",
              border: "none",
              background: "#1a1a1a",
              color: "#ffffff",
              cursor: "pointer",
            }}
          >
            Save
          </button>
        </Form>
      </s-section>

      <s-section heading="Usage This Billing Period">
        <s-paragraph>
          <strong>Current Plan:</strong> {billing.plan.name} ($
          {billing.plan.monthlyPriceUsd}/month · {billing.status}
          {billing.isTest ? " · Test Mode" : ""})
        </s-paragraph>
        <s-paragraph>
          <strong>Products:</strong> {billing.usage.productCount} /{" "}
          {billing.plan.maxProducts}
        </s-paragraph>
        <s-paragraph>
          <strong>AI Requests:</strong> {billing.usage.aiRequests} /{" "}
          {billing.plan.maxAiRequestsPerMonth}
        </s-paragraph>
        <s-paragraph>
          <strong>AI Fields Generated:</strong>{" "}
          {billing.usage.aiFieldsGenerated} · <strong>Tokens Used:</strong>{" "}
          {billing.usage.aiTokens}
        </s-paragraph>
      </s-section>

      <s-section heading="Plans (Hypotheses — Dev Test Mode)">
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))",
            gap: "12px",
          }}
        >
          {plans.map((plan) => {
            const isCurrent = plan.id === billing.plan.id;
            return (
              <div
                key={plan.id}
                style={{
                  border: isCurrent ? "2px solid #008060" : "1px solid #e1e3e5",
                  borderRadius: "8px",
                  padding: "14px",
                  background: "#ffffff",
                }}
              >
                <div style={{ fontWeight: 600, fontSize: "15px" }}>
                  {plan.name}
                </div>
                <div style={{ fontSize: "22px", fontWeight: 700, margin: "6px 0" }}>
                  ${plan.monthlyPriceUsd}
                  <span style={{ fontSize: "12px", fontWeight: 400, color: "#616161" }}>
                    /month
                  </span>
                </div>
                <p style={{ fontSize: "12px", color: "#4b5563", minHeight: "36px" }}>
                  {plan.description}
                </p>
                <Form method="post">
                  <input type="hidden" name="intent" value="change_plan" />
                  <input type="hidden" name="planId" value={plan.id} />
                  <button
                    type="submit"
                    disabled={isCurrent}
                    style={{
                      width: "100%",
                      padding: "7px 12px",
                      borderRadius: "6px",
                      border: isCurrent ? "1px solid #008060" : "none",
                      background: isCurrent ? "#f0fdf4" : "#1a1a1a",
                      color: isCurrent ? "#065f46" : "#ffffff",
                      cursor: isCurrent ? "default" : "pointer",
                      fontSize: "13px",
                    }}
                  >
                    {isCurrent ? "Current Plan" : `Switch to ${plan.name}`}
                  </button>
                </Form>
              </div>
            );
          })}
        </div>
        <p style={{ fontSize: "12px", color: "#616161", marginTop: "10px" }}>
          Prices above are initial hypotheses from Blueprint Section 16. Plan
          switching here runs in dev/test mode; production billing will use
          Shopify Billing API / Managed Pricing before live launch.
        </p>
      </s-section>

      <s-section heading="Help, Support &amp; FAQ">
        <s-unordered-list>
          <s-list-item>
            <strong>Will AI ever change my live products automatically?</strong>{" "}
            No. Every AI draft is saved as <code>PENDING</code> and can only be
            written to Shopify after you explicitly Approve or Edit &amp; Approve
            it.
          </s-list-item>
          <s-list-item>
            <strong>Does CatalogIQ guarantee Google rankings or sales?</strong>{" "}
            No. The Catalog Health Score reflects only CatalogIQ&apos;s
            documented deterministic data-quality rules in{" "}
            <code>docs/SCORING.md</code>.
          </s-list-item>
          <s-list-item>
            <strong>What happens if I uninstall CatalogIQ?</strong> Access
            sessions are removed immediately on uninstall, and all shop data is
            permanently deleted when Shopify sends the mandatory{" "}
            <code>shop/redact</code> compliance webhook.
          </s-list-item>
          <s-list-item>
            <strong>Support contact:</strong> Configure your public support
            email (e.g. <code>support@your-domain.com</code>) before Shopify App
            Store submission.
          </s-list-item>
        </s-unordered-list>
      </s-section>
    </s-page>
  );
}

export const headers: HeadersFunction = (headersArgs) => {
  return boundary.headers(headersArgs);
};
