import type {
  Prisma,
  PrismaClient,
  SuggestionStatus,
  IssueStatus,
  JobStatus,
  JobType,
} from "@prisma/client";
import defaultDb from "../db.server";

/**
 * Shop-scoped repository factory.
 *
 * SECURITY:
 * Every method requires an authenticated `shopId` bound at factory creation time.
 * All reads, updates, and deletes include `shopId` in the `where` clause so that
 * one shop can never access or mutate another shop's records.
 */
export function createShopRepository(
  shopId: string,
  db: PrismaClient = defaultDb,
) {
  if (!shopId || typeof shopId !== "string") {
    throw new Error("createShopRepository requires a non-empty shopId.");
  }

  return {
    shopId,

    // --- Products ---
    products: {
      list(options?: { skip?: number; take?: number; includeDeleted?: boolean }) {
        return db.product.findMany({
          where: {
            shopId,
            ...(options?.includeDeleted ? {} : { deletedAt: null }),
          },
          orderBy: { updatedAt: "desc" },
          skip: options?.skip,
          take: options?.take,
        });
      },

      findById(productId: string) {
        return db.product.findFirst({
          where: { id: productId, shopId },
          include: { variants: true, images: true },
        });
      },

      findByShopifyId(shopifyProductId: string) {
        return db.product.findUnique({
          where: {
            shopId_shopifyProductId: { shopId, shopifyProductId },
          },
        });
      },

      upsert(
        shopifyProductId: string,
        data: Omit<
          Prisma.ProductUncheckedCreateInput,
          "shopId" | "shopifyProductId" | "id"
        >,
      ) {
        return db.product.upsert({
          where: {
            shopId_shopifyProductId: { shopId, shopifyProductId },
          },
          update: { ...data, deletedAt: null },
          create: { ...data, shopId, shopifyProductId },
        });
      },

      updateById(
        productId: string,
        data: Omit<
          Prisma.ProductUncheckedUpdateManyInput,
          "shopId" | "id" | "shopifyProductId"
        >,
      ) {
        return db.product.updateMany({
          where: { id: productId, shopId },
          data,
        });
      },

      deleteById(productId: string) {
        return db.product.deleteMany({
          where: { id: productId, shopId },
        });
      },
    },

    // --- Audit Scans ---
    auditScans: {
      list(take = 20) {
        return db.auditScan.findMany({
          where: { shopId },
          orderBy: { createdAt: "desc" },
          take,
        });
      },

      findById(scanId: string) {
        return db.auditScan.findFirst({
          where: { id: scanId, shopId },
        });
      },

      create(
        data: Omit<Prisma.AuditScanUncheckedCreateInput, "shopId" | "id">,
      ) {
        return db.auditScan.create({
          data: { ...data, shopId },
        });
      },
    },

    // --- Audit Issues ---
    auditIssues: {
      list(filters?: {
        scanId?: string;
        productId?: string;
        status?: IssueStatus;
        fieldKey?: string;
      }) {
        return db.auditIssue.findMany({
          where: {
            shopId,
            ...(filters?.scanId ? { scanId: filters.scanId } : {}),
            ...(filters?.productId ? { productId: filters.productId } : {}),
            ...(filters?.status ? { status: filters.status } : {}),
            ...(filters?.fieldKey ? { fieldKey: filters.fieldKey } : {}),
          },
          orderBy: { createdAt: "desc" },
        });
      },

      findById(issueId: string) {
        return db.auditIssue.findFirst({
          where: { id: issueId, shopId },
        });
      },
    },

    // --- AI Suggestions ---
    aiSuggestions: {
      list(filters?: {
        productId?: string;
        status?: SuggestionStatus;
        fieldKey?: string;
      }) {
        return db.aiSuggestion.findMany({
          where: {
            shopId,
            ...(filters?.productId ? { productId: filters.productId } : {}),
            ...(filters?.status ? { status: filters.status } : {}),
            ...(filters?.fieldKey ? { fieldKey: filters.fieldKey } : {}),
          },
          orderBy: { createdAt: "desc" },
        });
      },

      findById(suggestionId: string) {
        return db.aiSuggestion.findFirst({
          where: { id: suggestionId, shopId },
        });
      },

      updateStatusById(suggestionId: string, status: SuggestionStatus) {
        return db.aiSuggestion.updateMany({
          where: { id: suggestionId, shopId },
          data: { status },
        });
      },

      deleteById(suggestionId: string) {
        return db.aiSuggestion.deleteMany({
          where: { id: suggestionId, shopId },
        });
      },
    },

    // --- Background Jobs ---
    backgroundJobs: {
      list(filters?: { type?: JobType; status?: JobStatus; take?: number }) {
        return db.backgroundJob.findMany({
          where: {
            shopId,
            ...(filters?.type ? { type: filters.type } : {}),
            ...(filters?.status ? { status: filters.status } : {}),
          },
          orderBy: { createdAt: "desc" },
          take: filters?.take ?? 20,
        });
      },

      findById(jobId: string) {
        return db.backgroundJob.findFirst({
          where: { id: jobId, shopId },
        });
      },

      create(
        data: Omit<Prisma.BackgroundJobUncheckedCreateInput, "shopId" | "id">,
      ) {
        return db.backgroundJob.create({
          data: { ...data, shopId },
        });
      },
    },
  };
}

export type ShopRepository = ReturnType<typeof createShopRepository>;
