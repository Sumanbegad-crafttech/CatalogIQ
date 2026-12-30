type LogLevel = "info" | "warn" | "error";

const REDACTED_KEYS = new Set([
  "accesstoken",
  "refreshtoken",
  "apikey",
  "ai_provider_api_key",
  "shopify_api_secret",
  "database_url",
  "redis_url",
  "authorization",
  "cookie",
  "x-goog-api-key",
]);

function sanitizeMeta(meta?: Record<string, unknown>): Record<string, unknown> {
  if (!meta) return {};
  const clean: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(meta)) {
    if (REDACTED_KEYS.has(key.toLowerCase())) {
      clean[key] = "[REDACTED]";
      continue;
    }
    if (typeof value === "string" && value.length > 500) {
      clean[key] = `${value.slice(0, 500)}...`;
      continue;
    }
    clean[key] = value;
  }
  return clean;
}

export function logEvent(
  level: LogLevel,
  event: string,
  meta?: Record<string, unknown>,
): void {
  const entry = {
    timestamp: new Date().toISOString(),
    level,
    service: "catalogiq",
    event,
    ...sanitizeMeta(meta),
  };
  const line = JSON.stringify(entry);
  if (level === "error") {
    console.error(line);
  } else if (level === "warn") {
    console.warn(line);
  } else {
    console.log(line);
  }
}
