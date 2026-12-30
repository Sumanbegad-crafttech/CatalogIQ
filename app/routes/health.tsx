import db from "../db.server";
import { getJobQueue } from "../services/queue.server";

/**
 * Lightweight health check endpoint for uptime monitoring & deployment probes.
 * Never exposes secrets, stack traces, or merchant data.
 */
export const loader = async () => {
  const timestamp = new Date().toISOString();
  try {
    await db.$queryRaw`SELECT 1`;
    const queueMode = getJobQueue().mode;
    return Response.json(
      {
        status: "ok",
        database: "connected",
        queueMode,
        timestamp,
      },
      { status: 200 },
    );
  } catch {
    return Response.json(
      {
        status: "degraded",
        database: "unreachable",
        timestamp,
      },
      { status: 503 },
    );
  }
};
