import type { PrismaClient } from "@prisma/client";
import defaultDb from "../db.server";

export type PlanId = "FREE" | "STARTER" | "GROWTH" | "BUSINESS";

export interface PlanConfig {
  id: PlanId;
  name: string;
  monthlyPriceUsd: number;
  maxProducts: number;
  maxAiRequestsPerMonth: number;
  description: string;
}

/**
 * Configurable pricing hypotheses from Blueprint Section 16.
 * Final pricing should be validated with pilot merchants and AI cost benchmarks.
 */
export const CATALOGIQ_PLANS: Record<PlanId, PlanConfig> = {
  FREE: {
    id: "FREE",
    name: "Free",
    monthlyPriceUsd: 0,
    maxProducts: 50,
    maxAiRequestsPerMonth: 25,
    description: "Up to 50 products, basic audit, limited AI suggestions.",
  },
  STARTER: {
    id: "STARTER",
    name: "Starter",
    monthlyPriceUsd: 19,
    maxProducts: 500,
    maxAiRequestsPerMonth: 300,
    description: "Up to 500 products and 300 AI enrichment requests/month.",
  },
  GROWTH: {
    id: "GROWTH",
    name: "Growth",
    monthlyPriceUsd: 49,
    maxProducts: 2500,
    maxAiRequestsPerMonth: 1500,
    description: "Up to 2,500 products and 1,500 AI enrichment requests/month.",
  },
  BUSINESS: {
    id: "BUSINESS",
    name: "Business",
    monthlyPriceUsd: 99,
    maxProducts: 10000,
    maxAiRequestsPerMonth: 5000,
    description: "Up to 10,000 products and 5,000 AI enrichment requests/month.",
  },
};

export const PLAN_LIST: PlanConfig[] = [
  CATALOGIQ_PLANS.FREE,
  CATALOGIQ_PLANS.STARTER,
  CATALOGIQ_PLANS.GROWTH,
  CATALOGIQ_PLANS.BUSINESS,
];

export class PlanLimitError extends Error {
  readonly status = 402;
  readonly upgradeUrl = "/app/settings";
  constructor(message: string) {
    super(message);
    this.name = "PlanLimitError";
  }
}

export function getPlanConfig(planId: string | null | undefined): PlanConfig {
  const key = (planId ?? "FREE").toUpperCase() as PlanId;
  return CATALOGIQ_PLANS[key] ?? CATALOGIQ_PLANS.FREE;
}

export function getCurrentBillingPeriod(now = new Date()): {
  periodStart: Date;
  periodEnd: Date;
} {
  const periodStart = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1),
  );
  const periodEnd = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1),
  );
  return { periodStart, periodEnd };
}

export interface ShopBillingState {
  plan: PlanConfig;
  subscriptionStatus: string;
  isTest: boolean;
  periodStart: Date;
  periodEnd: Date;
  usage: {
    productCount: number;
    aiRequests: number;
    aiFieldsGenerated: number;
    aiTokens: number;
  };
}

export async function getShopBillingState(
  shopId: string,
  db: PrismaClient = defaultDb,
): Promise<ShopBillingState> {
  const { periodStart, periodEnd } = getCurrentBillingPeriod();

  const [shop, subscription, productCount, usageRows] = await Promise.all([
    db.shop.findUnique({ where: { id: shopId }, select: { plan: true } }),
    db.subscription.findUnique({ where: { shopId } }),
    db.product.count({ where: { shopId, deletedAt: null } }),
    db.usageRecord.findMany({
      where: {
        shopId,
        periodStart: { gte: periodStart },
        periodEnd: { lte: periodEnd },
      },
      select: { usageType: true, quantity: true },
    }),
  ]);

  const activePlanId =
    subscription && (subscription.status === "ACTIVE" || subscription.status === "TRIAL")
      ? subscription.plan
      : shop?.plan ?? "FREE";

  let aiRequests = 0;
  let aiFieldsGenerated = 0;
  let aiTokens = 0;

  for (const row of usageRows) {
    if (row.usageType === "AI_REQUEST") aiRequests += row.quantity;
    if (row.usageType === "AI_FIELDS_GENERATED") aiFieldsGenerated += row.quantity;
    if (row.usageType === "AI_TOKENS") aiTokens += row.quantity;
  }

  return {
    plan: getPlanConfig(activePlanId),
    subscriptionStatus: subscription?.status ?? "ACTIVE",
    isTest: subscription?.isTest ?? true,
    periodStart,
    periodEnd,
    usage: {
      productCount,
      aiRequests,
      aiFieldsGenerated,
      aiTokens,
    },
  };
}

/**
 * Server-enforced product count check against the shop's active plan.
 */
export async function assertProductLimit(
  shopId: string,
  requestedAdditional = 0,
  db: PrismaClient = defaultDb,
): Promise<void> {
  const state = await getShopBillingState(shopId, db);
  if (state.usage.productCount + requestedAdditional > state.plan.maxProducts) {
    throw new PlanLimitError(
      `Your ${state.plan.name} plan supports up to ${state.plan.maxProducts} products (current: ${state.usage.productCount}). Upgrade in Settings to scan or import more products.`,
    );
  }
}

/**
 * Server-enforced AI request allowance check against the shop's active plan.
 */
export async function assertAiRequestLimit(
  shopId: string,
  requestedCount = 1,
  db: PrismaClient = defaultDb,
): Promise<void> {
  const state = await getShopBillingState(shopId, db);
  if (
    state.usage.aiRequests + requestedCount >
    state.plan.maxAiRequestsPerMonth
  ) {
    throw new PlanLimitError(
      `Monthly AI request limit reached on the ${state.plan.name} plan (${state.usage.aiRequests}/${state.plan.maxAiRequestsPerMonth}). Upgrade in Settings to continue generating suggestions.`,
    );
  }
}

/**
 * Updates a shop's subscription record in test/dev mode.
 * Production deployments should create/confirm Shopify Billing API charges
 * or Managed Pricing before activating paid plans.
 */
export async function setShopPlanTestMode(
  shopId: string,
  planId: PlanId,
  db: PrismaClient = defaultDb,
) {
  const plan = CATALOGIQ_PLANS[planId];
  if (!plan) {
    throw new Error(`Invalid plan: ${planId}`);
  }
  const { periodStart, periodEnd } = getCurrentBillingPeriod();

  return db.$transaction(async (tx) => {
    await tx.shop.update({
      where: { id: shopId },
      data: { plan: plan.id },
    });

    return tx.subscription.upsert({
      where: { shopId },
      update: {
        plan: plan.id,
        status: "ACTIVE",
        currentPeriodStart: periodStart,
        currentPeriodEnd: periodEnd,
        isTest: true,
      },
      create: {
        shopId,
        plan: plan.id,
        status: "ACTIVE",
        currentPeriodStart: periodStart,
        currentPeriodEnd: periodEnd,
        isTest: true,
      },
    });
  });
}
