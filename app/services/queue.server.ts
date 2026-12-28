import type { JobType } from "@prisma/client";

export interface EnqueuedJobPayload {
  /** Database BackgroundJob record ID */
  jobId: string;
  /** Verified shop ID — never pass access tokens or secrets in job payloads */
  shopId: string;
  type: JobType;
  options?: Record<string, unknown>;
}

export type JobHandler = (payload: EnqueuedJobPayload) => Promise<void>;

export interface JobQueue {
  readonly mode: "bullmq" | "in-process";
  registerHandler(type: JobType, handler: JobHandler): void;
  enqueue(payload: EnqueuedJobPayload): Promise<{ queueJobId: string }>;
}

let hasLoggedFallbackWarning = false;

/**
 * In-process background job runner used when Redis is not configured or unavailable
 * in development. Executes jobs asynchronously via `setImmediate` so HTTP requests
 * never block while keeping the exact same `JobQueue` interface as BullMQ.
 */
export class InProcessJobQueue implements JobQueue {
  readonly mode = "in-process" as const;
  private readonly handlers = new Map<JobType, JobHandler>();
  private counter = 0;

  registerHandler(type: JobType, handler: JobHandler): void {
    this.handlers.set(type, handler);
  }

  async enqueue(payload: EnqueuedJobPayload): Promise<{ queueJobId: string }> {
    this.counter += 1;
    const queueJobId = `inproc-${payload.type.toLowerCase()}-${Date.now()}-${this.counter}`;

    const handler = this.handlers.get(payload.type);
    if (!handler) {
      throw new Error(`No handler registered for job type: ${payload.type}`);
    }

    // Defer execution so the HTTP response returns immediately
    setImmediate(() => {
      handler(payload).catch((err) => {
        console.error(
          `[CatalogIQ Queue] In-process job ${queueJobId} (${payload.type}) failed:`,
          err instanceof Error ? err.message : String(err),
        );
      });
    });

    return { queueJobId };
  }
}

let singletonQueue: JobQueue | null = null;

/**
 * Returns the active JobQueue instance.
 * Falls back to `InProcessJobQueue` with a clear warning whenever `REDIS_URL`
 * is unset or points to an unconfigured local dev environment.
 */
export function getJobQueue(): JobQueue {
  if (singletonQueue) {
    return singletonQueue;
  }

  const redisUrl = process.env.REDIS_URL?.trim();
  const isRedisExplicitlyEnabled =
    Boolean(redisUrl) && process.env.QUEUE_MODE === "bullmq";

  if (!isRedisExplicitlyEnabled) {
    if (!hasLoggedFallbackWarning) {
      hasLoggedFallbackWarning = true;
      console.warn(
        "[CatalogIQ Queue] WARNING: Redis/BullMQ is not enabled (set REDIS_URL and QUEUE_MODE=bullmq to activate). Using in-process fallback queue for development. Jobs will not survive server restarts.",
      );
    }
    singletonQueue = new InProcessJobQueue();
    return singletonQueue;
  }

  // BullMQ adapter hook: when REDIS_URL + QUEUE_MODE=bullmq are enabled,
  // Phase 10 / production deployment wires Redis + BullMQ directly into this interface.
  console.warn(
    "[CatalogIQ Queue] WARNING: QUEUE_MODE=bullmq requested, but BullMQ worker package is not yet installed. Falling back to in-process queue.",
  );
  singletonQueue = new InProcessJobQueue();
  return singletonQueue;
}

/** Test helper to swap or reset the queue instance */
export function setJobQueueForTesting(queue: JobQueue | null): void {
  singletonQueue = queue;
}
