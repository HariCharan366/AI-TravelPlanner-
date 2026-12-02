import { z } from "zod";
import { getServerEnv } from "@/lib/env";

export type FreeAiProviderId = "gemini" | "groq" | "openrouter" | "cloudflare";

export interface ProviderConfig {
  id: FreeAiProviderId;
  model: string;
  fallbackModels?: string[];
  apiKey: string;
  accountId?: string;
}

export interface ProviderAttemptLog {
  provider: FreeAiProviderId;
  model: string;
  ok: boolean;
  statusCode?: number;
  error?: string;
  latencyMs: number;
}

export class ProviderRequestError extends Error {
  constructor(
    message: string,
    public readonly statusCode?: number,
    public readonly retryable = true
  ) {
    super(message);
  }
}

export function getConfiguredAiProviders(): ProviderConfig[] {
  if (process.env.DISABLE_EXTERNAL_AI === "1") {
    return [];
  }
  const env = getServerEnv();
  const list: ProviderConfig[] = [];

  if (env.GEMINI_API_KEY) {
    const geminiFallbackModels =
      env.GEMINI_FALLBACK_MODEL && env.GEMINI_FALLBACK_MODEL !== env.GEMINI_MODEL
        ? [env.GEMINI_FALLBACK_MODEL]
        : [];
    list.push({
      id: "gemini",
      model: env.GEMINI_MODEL,
      fallbackModels: geminiFallbackModels,
      apiKey: env.GEMINI_API_KEY,
    });
  }
  if (env.GROQ_API_KEY) {
    list.push({
      id: "groq",
      model: env.GROQ_MODEL,
      apiKey: env.GROQ_API_KEY,
    });
  }
  if (env.OPENROUTER_API_KEY) {
    // Enforce free-only models on OpenRouter so credits are never consumed accidentally
    const safeModel = env.OPENROUTER_MODEL.endsWith(":free")
      ? env.OPENROUTER_MODEL
      : "meta-llama/llama-3.3-70b-instruct:free";
    list.push({
      id: "openrouter",
      model: safeModel,
      apiKey: env.OPENROUTER_API_KEY,
    });
  }
  if (env.CLOUDFLARE_ACCOUNT_ID && env.CLOUDFLARE_API_TOKEN) {
    list.push({
      id: "cloudflare",
      model: env.CLOUDFLARE_AI_MODEL,
      apiKey: env.CLOUDFLARE_API_TOKEN,
      accountId: env.CLOUDFLARE_ACCOUNT_ID,
    });
  }

  return list;
}

function extractJsonText(raw: string): string {
  const trimmed = raw.trim();
  const fencedMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fencedMatch?.[1]) {
    return fencedMatch[1].trim();
  }
  const firstBrace = trimmed.indexOf("{");
  const lastBrace = trimmed.lastIndexOf("}");
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    return trimmed.slice(firstBrace, lastBrace + 1);
  }
  return trimmed;
}

async function callSingleProviderText(params: {
  provider: ProviderConfig;
  systemPrompt: string;
  userPrompt: string;
  expectJson: boolean;
  timeoutMs: number;
  maxTokens: number;
}): Promise<string> {
  const { provider, systemPrompt, userPrompt, expectJson, timeoutMs, maxTokens } = params;
  const signal = AbortSignal.timeout(timeoutMs);

  if (provider.id === "gemini") {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      provider.model
    )}:generateContent`;
    const res = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": provider.apiKey,
      },
      signal,
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemPrompt }] },
        contents: [{ role: "user", parts: [{ text: userPrompt }] }],
        generationConfig: {
          temperature: 0.35,
          maxOutputTokens: maxTokens,
          ...(expectJson ? { responseMimeType: "application/json" } : {}),
        },
      }),
    });
    if (!res.ok) {
      throw new ProviderRequestError(`Gemini HTTP ${res.status}`, res.status, true);
    }
    const json = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const text = json.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("") ?? "";
    if (!text.trim()) throw new ProviderRequestError("Empty Gemini response", 502, true);
    return text;
  }

  if (provider.id === "groq" || provider.id === "openrouter") {
    const endpoint =
      provider.id === "groq"
        ? "https://api.groq.com/openai/v1/chat/completions"
        : "https://openrouter.ai/api/v1/chat/completions";

    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      Authorization: `Bearer ${provider.apiKey}`,
    };
    if (provider.id === "openrouter") {
      headers["HTTP-Referer"] = "https://travelmate-ai.local";
      headers["X-Title"] = "TravelMate AI";
    }

    const res = await fetch(endpoint, {
      method: "POST",
      headers,
      signal,
      body: JSON.stringify({
        model: provider.model,
        temperature: 0.35,
        max_tokens: maxTokens,
        ...(expectJson && provider.id === "groq"
          ? { response_format: { type: "json_object" } }
          : {}),
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userPrompt },
        ],
      }),
    });
    if (!res.ok) {
      throw new ProviderRequestError(`${provider.id} HTTP ${res.status}`, res.status, true);
    }
    const json = (await res.json()) as {
      choices?: Array<{ message?: { content?: string | null } }>;
    };
    const text = json.choices?.[0]?.message?.content ?? "";
    if (!text.trim()) throw new ProviderRequestError(`Empty ${provider.id} response`, 502, true);
    return text;
  }

  // Cloudflare Workers AI
  const cfUrl = `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(
    provider.accountId ?? ""
  )}/ai/run/${provider.model}`;
  const res = await fetch(cfUrl, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${provider.apiKey}`,
    },
    signal,
    body: JSON.stringify({
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userPrompt },
      ],
      max_tokens: maxTokens,
      temperature: 0.35,
    }),
  });
  if (!res.ok) {
    throw new ProviderRequestError(`Cloudflare HTTP ${res.status}`, res.status, true);
  }
  const json = (await res.json()) as { result?: { response?: string }; response?: string };
  const text = json.result?.response ?? json.response ?? "";
  if (!text.trim()) throw new ProviderRequestError("Empty Cloudflare response", 502, true);
  return text;
}

async function executeWithModelFallback<T>(
  provider: ProviderConfig,
  fn: (effectiveProvider: ProviderConfig) => Promise<T>,
  onAttemptModel?: (model: string) => void
): Promise<{ value: T; modelUsed: string }> {
  const candidateModels = [
    provider.model,
    ...(provider.fallbackModels ?? []).filter((m) => Boolean(m) && m !== provider.model),
  ];

  let lastError: unknown;
  for (let i = 0; i < candidateModels.length; i++) {
    const model = candidateModels[i]!;
    onAttemptModel?.(model);
    try {
      const value = await fn({ ...provider, model });
      return { value, modelUsed: model };
    } catch (err) {
      lastError = err;
      const statusCode = err instanceof ProviderRequestError ? err.statusCode : undefined;
      const shouldTryFallback = statusCode === 404 || statusCode === 429;
      if (!shouldTryFallback || i === candidateModels.length - 1) {
        throw err;
      }
    }
  }
  throw lastError;
}

export async function generateJsonWithFailover<T>(params: {
  systemPrompt: string;
  userPrompt: string;
  schema: z.ZodType<T>;
  maxTokens?: number;
  timeoutMs?: number;
  providersOverride?: ProviderConfig[];
}): Promise<
  | {
      ok: true;
      data: T;
      providerUsed: FreeAiProviderId;
      modelUsed: string;
      retriesCount: number;
      attempts: ProviderAttemptLog[];
    }
  | {
      ok: false;
      retriesCount: number;
      attempts: ProviderAttemptLog[];
      errorCode: string;
    }
> {
  const providers = params.providersOverride ?? getConfiguredAiProviders();
  const env = getServerEnv();
  const timeoutMs = params.timeoutMs ?? env.AI_TIMEOUT_MS;
  const maxTokens = params.maxTokens ?? 2600;
  const attempts: ProviderAttemptLog[] = [];
  let retriesCount = 0;

  if (providers.length === 0) {
    return {
      ok: false,
      retriesCount: 0,
      attempts,
      errorCode: "NO_AI_PROVIDERS_CONFIGURED",
    };
  }

  for (const provider of providers) {
    const start = Date.now();
    let currentModel = provider.model;
    try {
      const firstAttempt = await executeWithModelFallback(
        provider,
        (effectiveProvider) =>
          callSingleProviderText({
            provider: effectiveProvider,
            systemPrompt: params.systemPrompt,
            userPrompt: params.userPrompt,
            expectJson: true,
            timeoutMs,
            maxTokens,
          }),
        (model) => {
          currentModel = model;
        }
      );

      const firstParsedResult = parseAndValidate(firstAttempt.value, params.schema);
      if (firstParsedResult.ok) {
        attempts.push({
          provider: provider.id,
          model: firstAttempt.modelUsed,
          ok: true,
          latencyMs: Date.now() - start,
        });
        return {
          ok: true,
          data: firstParsedResult.data,
          providerUsed: provider.id,
          modelUsed: firstAttempt.modelUsed,
          retriesCount,
          attempts,
        };
      }

      // Strict Zod retry ONCE with validation error feedback appended
      retriesCount += 1;
      const retryPrompt = [
        params.userPrompt,
        "",
        `Your previous JSON output failed schema validation: ${firstParsedResult.errorSummary}.`,
        "Fix ONLY those schema issues and return strictly valid JSON matching the exact schema with no extra markdown.",
      ].join("\n");

      const remainingFallbacks = (provider.fallbackModels ?? []).filter(
        (m) => Boolean(m) && m !== firstAttempt.modelUsed
      );
      const retryProvider: ProviderConfig = {
        ...provider,
        model: firstAttempt.modelUsed,
        fallbackModels:
          firstAttempt.modelUsed === provider.model ? remainingFallbacks : [],
      };

      const secondAttempt = await executeWithModelFallback(
        retryProvider,
        (effectiveProvider) =>
          callSingleProviderText({
            provider: effectiveProvider,
            systemPrompt: params.systemPrompt,
            userPrompt: retryPrompt,
            expectJson: true,
            timeoutMs,
            maxTokens,
          }),
        (model) => {
          currentModel = model;
        }
      );
      const secondParsedResult = parseAndValidate(secondAttempt.value, params.schema);
      if (secondParsedResult.ok) {
        attempts.push({
          provider: provider.id,
          model: secondAttempt.modelUsed,
          ok: true,
          latencyMs: Date.now() - start,
        });
        return {
          ok: true,
          data: secondParsedResult.data,
          providerUsed: provider.id,
          modelUsed: secondAttempt.modelUsed,
          retriesCount,
          attempts,
        };
      }

      attempts.push({
        provider: provider.id,
        model: secondAttempt.modelUsed,
        ok: false,
        error: `Validation failed after retry: ${secondParsedResult.errorSummary}`,
        latencyMs: Date.now() - start,
      });
    } catch (err) {
      const statusCode = err instanceof ProviderRequestError ? err.statusCode : undefined;
      const msg = err instanceof Error ? err.message : "Unknown upstream AI failure";
      attempts.push({
        provider: provider.id,
        model: currentModel,
        ok: false,
        statusCode,
        error: msg,
        latencyMs: Date.now() - start,
      });
    }
  }

  return {
    ok: false,
    retriesCount,
    attempts,
    errorCode: attempts[attempts.length - 1]?.statusCode
      ? `HTTP_${attempts[attempts.length - 1]?.statusCode}`
      : "ALL_FREE_AI_PROVIDERS_FAILED",
  };
}

function parseAndValidate<T>(
  raw: string,
  schema: z.ZodType<T>
): { ok: true; data: T } | { ok: false; errorSummary: string } {
  try {
    const cleaned = extractJsonText(raw);
    const jsonValue: unknown = JSON.parse(cleaned);
    const parsed = schema.safeParse(jsonValue);
    if (parsed.success) {
      return { ok: true, data: parsed.data };
    }
    const summary = parsed.error.issues
      .slice(0, 6)
      .map((i) => `${i.path.join(".") || "root"}: ${i.message}`)
      .join("; ");
    return { ok: false, errorSummary: summary };
  } catch (err) {
    return {
      ok: false,
      errorSummary: `Invalid JSON (${err instanceof Error ? err.message : "parse error"})`,
    };
  }
}

export async function streamTextWithFailover(params: {
  systemPrompt: string;
  userPrompt: string;
  onDelta: (chunk: string) => void;
  timeoutMs?: number;
  providersOverride?: ProviderConfig[];
}): Promise<
  | { ok: true; fullText: string; providerUsed: FreeAiProviderId; modelUsed: string }
  | { ok: false; errorCode: string }
> {
  const providers = params.providersOverride ?? getConfiguredAiProviders();
  if (providers.length === 0) {
    return { ok: false, errorCode: "NO_AI_PROVIDERS_CONFIGURED" };
  }

  const timeoutMs = params.timeoutMs ?? getServerEnv().AI_TIMEOUT_MS + 3000;

  for (const provider of providers) {
    try {
      const { value: fullText, modelUsed } = await executeWithModelFallback(
        provider,
        (effectiveProvider) =>
          streamSingleProvider({
            provider: effectiveProvider,
            systemPrompt: params.systemPrompt,
            userPrompt: params.userPrompt,
            onDelta: params.onDelta,
            timeoutMs,
          })
      );
      if (fullText.trim()) {
        return {
          ok: true,
          fullText,
          providerUsed: provider.id,
          modelUsed,
        };
      }
    } catch {
      // Failover cleanly to next free provider if stream hasn't emitted usable answer
    }
  }

  return { ok: false, errorCode: "ALL_STREAM_PROVIDERS_FAILED" };
}

async function streamSingleProvider(params: {
  provider: ProviderConfig;
  systemPrompt: string;
  userPrompt: string;
  onDelta: (chunk: string) => void;
  timeoutMs: number;
}): Promise<string> {
  const { provider, systemPrompt, userPrompt, onDelta, timeoutMs } = params;
  const signal = AbortSignal.timeout(timeoutMs);

  let res: Response;
  if (provider.id === "gemini") {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      provider.model
    )}:streamGenerateContent?alt=sse`;
    res = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": provider.apiKey,
      },
      signal,
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemPrompt }] },
        contents: [{ role: "user", parts: [{ text: userPrompt }] }],
        generationConfig: { temperature: 0.4, maxOutputTokens: 1400 },
      }),
    });
  } else if (provider.id === "groq" || provider.id === "openrouter") {
    const endpoint =
      provider.id === "groq"
        ? "https://api.groq.com/openai/v1/chat/completions"
        : "https://openrouter.ai/api/v1/chat/completions";
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      Authorization: `Bearer ${provider.apiKey}`,
    };
    if (provider.id === "openrouter") {
      headers["HTTP-Referer"] = "https://travelmate-ai.local";
      headers["X-Title"] = "TravelMate AI";
    }
    res = await fetch(endpoint, {
      method: "POST",
      headers,
      signal,
      body: JSON.stringify({
        model: provider.model,
        temperature: 0.4,
        max_tokens: 1400,
        stream: true,
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userPrompt },
        ],
      }),
    });
  } else {
    const cfUrl = `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(
      provider.accountId ?? ""
    )}/ai/run/${provider.model}`;
    res = await fetch(cfUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${provider.apiKey}`,
      },
      signal,
      body: JSON.stringify({
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userPrompt },
        ],
        stream: true,
        max_tokens: 1400,
      }),
    });
  }

  if (!res.ok) {
    throw new ProviderRequestError(`${provider.id} HTTP ${res.status}`, res.status, true);
  }

  if (!res.body) {
    throw new ProviderRequestError(`No stream body from ${provider.id}`, 502, true);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let full = "";

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line.startsWith("data:")) continue;
      const dataStr = line.slice(5).trim();
      if (!dataStr || dataStr === "[DONE]") continue;
      try {
        const chunkJson = JSON.parse(dataStr) as Record<string, unknown>;
        const delta = extractDeltaToken(provider.id, chunkJson);
        if (delta) {
          full += delta;
          onDelta(delta);
        }
      } catch {
        // Ignore partial SSE comment/heartbeat frames
      }
    }
  }

  return full;
}

function extractDeltaToken(providerId: FreeAiProviderId, payload: Record<string, unknown>): string {
  if (providerId === "gemini") {
    const candidates = payload.candidates as
      | Array<{ content?: { parts?: Array<{ text?: string }> } }>
      | undefined;
    return candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("") ?? "";
  }
  if (providerId === "cloudflare") {
    return typeof payload.response === "string" ? payload.response : "";
  }
  const choices = payload.choices as Array<{ delta?: { content?: string } }> | undefined;
  return choices?.[0]?.delta?.content ?? "";
}
