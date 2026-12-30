import { useEffect, useState } from "react";
import type {
  ActionFunctionArgs,
  HeadersFunction,
  LoaderFunctionArgs,
} from "react-router";
import { Form, useActionData, useLoaderData, useSubmit } from "react-router";
import { useAppBridge } from "@shopify/app-bridge-react";
import { boundary } from "@shopify/shopify-app-react-router/server";
import db from "../db.server";
import { requireShop } from "../services/auth.server";
import {
  PLAN_LIST,
  getShopBillingState,
  setShopPlanTestMode,
  type PlanConfig,
  type PlanId,
} from "../services/billing.server";
import {
  ConfirmModal,
  JobStatusBadge,
  PageHelpSection,
} from "../components/ui";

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
      message: `Switched to ${planId} plan (Test mode: billing is not live).`,
    };
  }

  return { ok: false, message: "Unknown settings action." };
};

export default function SettingsPage() {
  const { shop, lastSync, billing, plans } = useLoaderData<typeof loader>();
  const actionData = useActionData<typeof action>();
  const submit = useSubmit();
  const shopify = useAppBridge();
  const [confirmPlan, setConfirmPlan] = useState<PlanConfig | null>(null);

  useEffect(() => {
    if (actionData?.message) {
      shopify.toast.show(actionData.message);
    }
  }, [actionData, shopify]);

  const handleConfirmPlanChange = () => {
    if (!confirmPlan) return;
    const fd = new FormData();
    fd.set("intent", "change_plan");
    fd.set("planId", confirmPlan.id);
    submit(fd, { method: "POST" });
    setConfirmPlan(null);
  };

  return (
    <s-page heading="Settings">
      {confirmPlan && (
        <ConfirmModal
          title={`Switch to ${confirmPlan.name} plan?`}
          description={`Test mode: billing is not live. You will not be charged. This switches your store limit to ${confirmPlan.maxProducts} products and ${confirmPlan.maxAiRequestsPerMonth} AI requests per month.`}
          confirmLabel={`Switch to ${confirmPlan.name}`}
          onConfirm={handleConfirmPlanChange}
          onCancel={() => setConfirmPlan(null)}
        />
      )}

      {actionData?.message && (
        <s-section>
          <s-box padding="base" borderWidth="base" borderRadius="base" background="subdued">
            <s-paragraph>
              <strong>{actionData.ok ? "Saved:" : "Notice:"}</strong>{" "}
              {actionData.message}
            </s-paragraph>
          </s-box>
        </s-section>
      )}

      <s-section heading="Store connection">
        <s-paragraph>
          <strong>Store:</strong> {shop.domain}
        </s-paragraph>
        <s-paragraph>
          <strong>Status:</strong> {shop.isActive ? "Connected" : "Inactive"} ·{" "}
          <strong>Installed:</strong>{" "}
          {new Date(shop.installedAt).toLocaleDateString()}
        </s-paragraph>
        <s-paragraph>
          <strong>Last product import:</strong>{" "}
          {lastSync ? (
            <>
              <JobStatusBadge status={lastSync.status} />{" "}
              ({lastSync.processedItems} products
              {lastSync.completedAt
                ? `, ${new Date(lastSync.completedAt).toLocaleString()}`
                : ""}
              )
            </>
          ) : (
            "Not imported yet"
          )}
        </s-paragraph>
      </s-section>

      <s-section heading="Catalog checks">
        <div className="ciq-card">
          <Form
            method="post"
            style={{
              display: "flex",
              gap: "var(--ciq-space-3)",
              alignItems: "center",
              flexWrap: "wrap",
            }}
          >
            <input type="hidden" name="intent" value="update_rules" />
            <label
              htmlFor="settings-catalog-type"
              style={{ fontSize: "var(--ciq-text-sm)", fontWeight: 500, color: "var(--ciq-text)" }}
            >
              Store type:
            </label>
            <select
              id="settings-catalog-type"
              name="catalogType"
              defaultValue={shop.catalogType}
              style={{
                padding: "var(--ciq-space-2) var(--ciq-space-3)",
                borderRadius: "var(--ciq-radius-sm)",
                border: "1px solid var(--ciq-border-strong)",
                background: "var(--ciq-surface)",
                color: "var(--ciq-text)",
                fontSize: "var(--ciq-text-sm)",
              }}
            >
              <option value="fashion">Fashion &amp; Apparel (includes size, color, material, fit checks)</option>
              <option value="general">General Catalog (basic product checks only)</option>
            </select>
            <button type="submit" className="ciq-tab ciq-tab--active">
              Save
            </button>
          </Form>
        </div>
      </s-section>

      <s-section heading="AI usage this month">
        <div className="ciq-card">
          <s-paragraph>
            <strong>Current plan:</strong> {billing.plan.name} ($
            {billing.plan.monthlyPriceUsd}/month)
          </s-paragraph>
          <s-paragraph>
            <strong>Products:</strong> {billing.usage.productCount} of{" "}
            {billing.plan.maxProducts}
          </s-paragraph>
          <s-paragraph>
            <strong>AI requests used:</strong> {billing.usage.aiRequests} of{" "}
            {billing.plan.maxAiRequestsPerMonth}
          </s-paragraph>
          <s-paragraph>
            <strong>Fields drafted:</strong> {billing.usage.aiFieldsGenerated}
          </s-paragraph>
        </div>
      </s-section>

      <s-section heading="Plans">
        <div
          style={{
            background: "var(--ciq-warning-bg)",
            color: "var(--ciq-warning)",
            border: "1px solid var(--ciq-border)",
            borderRadius: "var(--ciq-radius-md)",
            padding: "var(--ciq-space-3) var(--ciq-space-4)",
            marginBottom: "var(--ciq-space-3)",
            fontSize: "var(--ciq-text-sm)",
            fontWeight: 600,
          }}
        >
          Test mode: billing is not live
        </div>
        <p style={{ fontSize: "var(--ciq-text-xs)", color: "var(--ciq-text-muted)", margin: "0 0 var(--ciq-space-3) 0" }}>
          Switching plans here only tests app limits on your development store —
          you will not be charged.
        </p>

        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))",
            gap: "var(--ciq-space-3)",
          }}
        >
          {plans.map((plan) => {
            const isCurrent = plan.id === billing.plan.id;
            return (
              <div
                key={plan.id}
                className="ciq-card"
                style={
                  isCurrent
                    ? { border: "2px solid var(--ciq-accent)" }
                    : undefined
                }
              >
                <div style={{ fontWeight: 600, fontSize: "var(--ciq-text-base)", color: "var(--ciq-text)" }}>
                  {plan.name}
                </div>
                <div style={{ fontSize: "22px", fontWeight: 700, margin: "6px 0", color: "var(--ciq-text)" }}>
                  ${plan.monthlyPriceUsd}
                  <span style={{ fontSize: "var(--ciq-text-xs)", fontWeight: 400, color: "var(--ciq-text-muted)" }}>
                    /month
                  </span>
                </div>
                <p style={{ fontSize: "var(--ciq-text-xs)", color: "var(--ciq-text-secondary)", minHeight: "36px" }}>
                  {plan.description}
                </p>
                <button
                  type="button"
                  disabled={isCurrent}
                  onClick={() => setConfirmPlan(plan)}
                  className={isCurrent ? "ciq-tab" : "ciq-tab ciq-tab--active"}
                  style={{
                    width: "100%",
                    justifyContent: "center",
                    cursor: isCurrent ? "default" : "pointer",
                  }}
                >
                  {isCurrent ? "Current plan" : `Switch to ${plan.name}`}
                </button>
              </div>
            );
          })}
        </div>
      </s-section>

      <PageHelpSection
        title="Help &amp; FAQ"
        items={[
          "Will AI ever change my live products automatically? No — every draft waits for your approval and confirmation.",
          "Does the product data score guarantee rankings or sales? No — it measures how complete your product details are.",
          "What happens if I uninstall CatalogIQ? Sessions are removed right away and store data is deleted following Shopify privacy rules.",
        ]}
      />
    </s-page>
  );
}

export const headers: HeadersFunction = (headersArgs) => {
  return boundary.headers(headersArgs);
};
