export type AIProviderErrorCode =
  | "MISSING_API_KEY"
  | "TIMEOUT"
  | "RATE_LIMIT"
  | "TOKEN_LIMIT"
  | "PROVIDER_ERROR"
  | "MALFORMED_OUTPUT";

export class AIProviderError extends Error {
  readonly code: AIProviderErrorCode;
  readonly retryable: boolean;
  readonly statusCode?: number;

  constructor(
    code: AIProviderErrorCode,
    message: string,
    options: { retryable?: boolean; statusCode?: number } = {},
  ) {
    super(message);
    this.name = "AIProviderError";
    this.code = code;
    this.retryable = options.retryable ?? false;
    this.statusCode = options.statusCode;
  }
}

export interface GenerateStructuredRequest {
  systemPrompt: string;
  userPrompt: string;
  timeoutMs?: number;
  maxOutputTokens?: number;
}

export interface GenerateStructuredResponse {
  rawText: string;
  provider: string;
  model: string;
  tokensUsed?: number;
}

export interface AIProvider {
  readonly name: string;
  readonly model: string;
  generateStructured(
    request: GenerateStructuredRequest,
  ): Promise<GenerateStructuredResponse>;
}

const DEFAULT_TIMEOUT_MS = 25000;
const DEFAULT_MAX_RETRIES = 2;
const DEFAULT_BACKOFF_MS = 800;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export interface GeminiProviderOptions {
  apiKey: string;
  model?: string;
  maxRetries?: number;
  baseBackoffMs?: number;
  fetchFn?: typeof fetch;
  sleepFn?: (ms: number) => Promise<void>;
}

/**
 * Server-side Google Gemini provider using the official Generative Language API.
 * API key is read strictly on the server and never logged or exposed to clients.
 */
export class GeminiProvider implements AIProvider {
  readonly name = "gemini";
  readonly model: string;
  private readonly apiKey: string;
  private readonly maxRetries: number;
  private readonly baseBackoffMs: number;
  private readonly fetchFn: typeof fetch;
  private readonly sleepFn: (ms: number) => Promise<void>;

  constructor(options: GeminiProviderOptions) {
    this.apiKey = options.apiKey.trim();
    this.model = options.model?.trim() || "gemini-3.5-flash-lite";
    this.maxRetries = options.maxRetries ?? DEFAULT_MAX_RETRIES;
    this.baseBackoffMs = options.baseBackoffMs ?? DEFAULT_BACKOFF_MS;
    this.fetchFn = options.fetchFn ?? fetch;
    this.sleepFn = options.sleepFn ?? sleep;
  }

  async generateStructured(
    request: GenerateStructuredRequest,
  ): Promise<GenerateStructuredResponse> {
    if (
      !this.apiKey ||
      this.apiKey === "your_ai_provider_api_key"
    ) {
      throw new AIProviderError(
        "MISSING_API_KEY",
        "AI_PROVIDER_API_KEY is not configured in .env. Please add a valid API key to generate live suggestions.",
        { retryable: false },
      );
    }

    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(this.model)}:generateContent`;
    const timeoutMs = request.timeoutMs ?? DEFAULT_TIMEOUT_MS;

    for (let attempt = 0; attempt <= this.maxRetries; attempt += 1) {
      const controller = new AbortController();
      const timeoutHandle = setTimeout(() => controller.abort(), timeoutMs);

      try {
        const res = await this.fetchFn(endpoint, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-goog-api-key": this.apiKey,
          },
          signal: controller.signal,
          body: JSON.stringify({
            systemInstruction: {
              parts: [{ text: request.systemPrompt }],
            },
            contents: [
              {
                role: "user",
                parts: [{ text: request.userPrompt }],
              },
            ],
            generationConfig: {
              responseMimeType: "application/json",
              temperature: 0.2,
              maxOutputTokens: request.maxOutputTokens ?? 1500,
            },
          }),
        });

        clearTimeout(timeoutHandle);

        if (res.status === 429) {
          if (attempt < this.maxRetries) {
            await this.sleepFn(this.baseBackoffMs * Math.pow(2, attempt));
            continue;
          }
          throw new AIProviderError(
            "RATE_LIMIT",
            "AI provider rate limit reached. Please retry shortly.",
            { retryable: true, statusCode: 429 },
          );
        }

        if (res.status >= 500 && attempt < this.maxRetries) {
          await this.sleepFn(this.baseBackoffMs * Math.pow(2, attempt));
          continue;
        }

        if (!res.ok) {
          const text = await res.text().catch(() => "");
          let providerMessage = "";
          try {
            const errJson = JSON.parse(text) as { error?: { message?: string } };
            providerMessage = errJson.error?.message?.slice(0, 200) ?? "";
          } catch {
            providerMessage = text.slice(0, 150);
          }
          // Redact anything resembling an API key
          if (this.apiKey && providerMessage.includes(this.apiKey)) {
            providerMessage = providerMessage.replaceAll(this.apiKey, "[REDACTED]");
          }

          if (text.toLowerCase().includes("token")) {
            throw new AIProviderError(
              "TOKEN_LIMIT",
              "Product prompt exceeded the model token limit.",
              { retryable: false, statusCode: res.status },
            );
          }
          throw new AIProviderError(
            "PROVIDER_ERROR",
            `AI provider returned HTTP ${res.status}${providerMessage ? `: ${providerMessage}` : "."}`,
            { retryable: res.status >= 500, statusCode: res.status },
          );
        }

        const data = (await res.json()) as {
          candidates?: Array<{
            finishReason?: string;
            content?: { parts?: Array<{ text?: string }> };
          }>;
          usageMetadata?: { totalTokenCount?: number };
        };

        const finishReason = data.candidates?.[0]?.finishReason;
        if (finishReason === "MAX_TOKENS") {
          throw new AIProviderError(
            "TOKEN_LIMIT",
            "AI output was truncated because it reached the maximum token limit.",
            { retryable: false },
          );
        }

        const rawText = data.candidates?.[0]?.content?.parts?.[0]?.text;
        if (!rawText) {
          throw new AIProviderError(
            "MALFORMED_OUTPUT",
            "AI provider returned an empty response.",
            { retryable: false },
          );
        }

        return {
          rawText,
          provider: this.name,
          model: this.model,
          tokensUsed: data.usageMetadata?.totalTokenCount,
        };
      } catch (err) {
        clearTimeout(timeoutHandle);

        if (err instanceof AIProviderError) {
          throw err;
        }

        const isAbort =
          err instanceof Error &&
          (err.name === "AbortError" || err.message.toLowerCase().includes("aborted"));

        if (isAbort) {
          throw new AIProviderError(
            "TIMEOUT",
            `AI provider request timed out after ${timeoutMs}ms.`,
            { retryable: true },
          );
        }

        if (attempt < this.maxRetries) {
          await this.sleepFn(this.baseBackoffMs * Math.pow(2, attempt));
          continue;
        }

        throw new AIProviderError(
          "PROVIDER_ERROR",
          err instanceof Error ? err.message : "Unknown AI provider error.",
          { retryable: true },
        );
      }
    }

    throw new AIProviderError(
      "PROVIDER_ERROR",
      "Exhausted AI provider retry attempts.",
      { retryable: false },
    );
  }
}

/**
 * Deterministic MockProvider for unit/integration tests and offline development.
 */
export class MockAIProvider implements AIProvider {
  readonly name = "mock";
  readonly model = "mock-v1";
  private readonly responder: (
    request: GenerateStructuredRequest,
    callIndex: number,
  ) => Promise<string> | string;
  private callCount = 0;

  constructor(
    responder: (
      request: GenerateStructuredRequest,
      callIndex: number,
    ) => Promise<string> | string,
  ) {
    this.responder = responder;
  }

  async generateStructured(
    request: GenerateStructuredRequest,
  ): Promise<GenerateStructuredResponse> {
    const idx = this.callCount;
    this.callCount += 1;
    const rawText = await this.responder(request, idx);
    return {
      rawText,
      provider: this.name,
      model: this.model,
      tokensUsed: 120,
    };
  }
}

/**
 * Factory selecting the configured server-side AI provider from env vars.
 */
export function getConfiguredAIProvider(): AIProvider {
  const provider = (process.env.AI_PROVIDER ?? "gemini").trim().toLowerCase();
  const model = process.env.AI_MODEL?.trim();
  const apiKey = process.env.AI_PROVIDER_API_KEY?.trim() ?? "";

  if (provider === "gemini") {
    return new GeminiProvider({ apiKey, model });
  }

  throw new AIProviderError(
    "PROVIDER_ERROR",
    `Unsupported AI_PROVIDER "${provider}". Currently supported: gemini.`,
    { retryable: false },
  );
}
