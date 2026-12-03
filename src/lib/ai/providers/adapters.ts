import { z } from "zod";
import { getServerEnv } from "@/lib/env";
import {
  classifyHttpFailureReason,
  classifyRuntimeErrorReason,
  formatSanitizedAttemptSummary,
  sanitizeAiErrorText,
  type AiFailureReasonCode,
} from "@/lib/ai/reason-codes";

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
  reasonCode: AiFailureReasonCode | "ok";
  error?: string;
  latencyMs: number;
}

export class ProviderRequestError extends Error {
  public readonly reasonCode: AiFailureReasonCode;

  constructor(
    message: string,
    public readonly statusCode?: number,
    public readonly retryable = true,
    reasonCode?: AiFailureReasonCode
  ) {
    super(sanitizeAiErrorText(message, 200));
    this.reasonCode = reasonCode ?? classifyHttpFailureReason(statusCode, message);
  }
}

const PROVIDER_COOLDOWN_MS = 90_000;
const MODEL_COOLDOWN_MS = 120_000;
const AUTH_COOLDOWN_MS = 120_000;

const healthCooldowns = new Map<
  string,
  { until: number; reasonCode: AiFailureReasonCode }
>();

export function clearProviderHealthCooldowns(): void {
  healthCooldowns.clear();
}

function getActiveCooldown(key: string): { until: number; reasonCode: AiFailureReasonCode } | null {
  const entry = healthCooldowns.get(key);
  if (!entry) return null;
  if (entry.until <= Date.now()) {
    healthCooldowns.delete(key);
    return null;
  }
  return entry;
}

function setCooldown(key: string, ttlMs: number, reasonCode: AiFailureReasonCode): void {
  healthCooldowns.set(key, { until: Date.now() + ttlMs, reasonCode });
}

function parseCsvModels(raw: string | undefined, primaryModel: string): string[] {
  if (!raw) return [];
  return Array.from(
    new Set(
      raw
        .split(",")
        .map((m) => m.trim())
        .filter((m) => Boolean(m) && m !== primaryModel)
    )
  );
}

export function getConfiguredAiProviders(): ProviderConfig[] {
  if (process.env.DISABLE_EXTERNAL_AI === "1") {
    return [];
  }
  const env = getServerEnv();
  const list: ProviderConfig[] = [];

  if (env.GEMINI_API_KEY) {
    const geminiFallbacks = parseCsvModels(env.GEMINI_FALLBACK_MODELS, env.GEMINI_MODEL);
    if (
      env.GEMINI_FALLBACK_MODEL &&
      env.GEMINI_FALLBACK_MODEL !== env.GEMINI_MODEL &&
      !geminiFallbacks.includes(env.GEMINI_FALLBACK_MODEL)
    ) {
      geminiFallbacks.unshift(env.GEMINI_FALLBACK_MODEL);
    }
    list.push({
      id: "gemini",
      model: env.GEMINI_MODEL,
      fallbackModels: geminiFallbacks,
      apiKey: env.GEMINI_API_KEY,
    });
  }

  if (env.GROQ_API_KEY) {
    list.push({
      id: "groq",
      model: env.GROQ_MODEL,
      fallbackModels: parseCsvModels(env.GROQ_FALLBACK_MODELS, env.GROQ_MODEL),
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

/**
 * Strips Markdown code fences and extracts the outermost JSON object from text responses.
 */
export function extractJsonText(raw: string): string {
  const trimmed = raw.trim();
  const fencedMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fencedMatch?.[1]) {
    return extractJsonText(fencedMatch[1]);
  }
  const firstBrace = trimmed.indexOf("{");
  const lastBrace = trimmed.lastIndexOf("}");
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    return trimmed.slice(firstBrace, lastBrace + 1);
  }
  return trimmed;
}

const GEMINI_SCHEMA_ALLOWED_KEYS = new Set([
  "type",
  "properties",
  "required",
  "items",
  "enum",
  "anyOf",
  "description",
]);

function simplifyNodeForGemini(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(simplifyNodeForGemini);
  if (node && typeof node === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(node)) {
      if (key === "const") {
        out.enum = [val];
        continue;
      }
      if (!GEMINI_SCHEMA_ALLOWED_KEYS.has(key)) continue;
      if (key === "properties" && val && typeof val === "object") {
        const mappedProps: Record<string, unknown> = {};
        for (const [propKey, propVal] of Object.entries(val as Record<string, unknown>)) {
          mappedProps[propKey] = simplifyNodeForGemini(propVal);
        }
        out[key] = mappedProps;
        continue;
      }
      if (key === "type" && val === "integer") {
        out[key] = "number";
        continue;
      }
      out[key] = simplifyNodeForGemini(val);
    }
    return out;
  }
  return node;
}

export function buildGeminiResponseJsonSchema(
  schema?: z.ZodType<unknown>
): Record<string, unknown> | undefined {
  if (!schema) return undefined;
  try {
    const raw = z.toJSONSchema(schema, { unrepresentable: "any" });
    const simplified = simplifyNodeForGemini(raw);
    if (simplified && typeof simplified === "object") {
      return simplified as Record<string, unknown>;
    }
  } catch {
    // Gracefully omit responseJsonSchema if schema shape cannot simplify cleanly
  }
  return undefined;
}

async function readSanitizedResponseError(res: Response): Promise<string> {
  const text = await res.text().catch(() => "");
  return sanitizeAiErrorText(text, 200);
}

async function callSingleProviderText(params: {
  provider: ProviderConfig;
  systemPrompt: string;
  userPrompt: string;
  expectJson: boolean;
  responseJsonSchema?: Record<string, unknown>;
  timeoutMs: number;
  maxTokens: number;
}): Promise<string> {
  const { provider, systemPrompt, userPrompt, expectJson, responseJsonSchema, timeoutMs, maxTokens } =
    params;

  if (provider.id === "gemini") {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      provider.model
    )}:generateContent`;

    const postGemini = async (includeSchema: boolean) => {
      const generationConfig: Record<string, unknown> = {
        temperature: 0.35,
        maxOutputTokens: maxTokens,
        ...(expectJson ? { responseMimeType: "application/json" } : {}),
        ...(expectJson && includeSchema && responseJsonSchema
          ? { responseJsonSchema }
          : {}),
      };
      return fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": provider.apiKey,
        },
        signal: AbortSignal.timeout(timeoutMs),
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemPrompt }] },
          contents: [{ role: "user", parts: [{ text: userPrompt }] }],
          generationConfig,
        }),
      });
    };

    let res = await postGemini(Boolean(responseJsonSchema));
    if (!res.ok && res.status === 400 && responseJsonSchema) {
      const snippet = await readSanitizedResponseError(res);
      if (/schema|state|constraint|responseJsonSchema/i.test(snippet)) {
        // Retry once cleanly with responseMimeType="application/json" only
        res = await postGemini(false);
      } else {
        throw new ProviderRequestError(
          `Gemini HTTP ${res.status}: ${snippet}`,
          res.status,
          false,
          classifyHttpFailureReason(res.status, snippet)
        );
      }
    }

    if (!res.ok) {
      const snippet = await readSanitizedResponseError(res);
      const reason = classifyHttpFailureReason(res.status, snippet);
      throw new ProviderRequestError(
        `Gemini HTTP ${res.status}: ${snippet}`,
        res.status,
        reason !== "http_401" && reason !== "http_403",
        reason
      );
    }

    const json = (await res.json()) as {
      candidates?: Array<{
        finishReason?: string;
        content?: { parts?: Array<{ text?: string }> };
      }>;
    };
    const candidate = json.candidates?.[0];
    const text = candidate?.content?.parts?.map((p) => p.text ?? "").join("") ?? "";
    if (candidate?.finishReason === "MAX_TOKENS" && expectJson) {
      try {
        JSON.parse(extractJsonText(text));
      } catch {
        throw new ProviderRequestError(
          "Gemini output hit MAX_TOKENS before finishing JSON",
          200,
          true,
          "invalid_json"
        );
      }
    }
    if (!text.trim()) {
      throw new ProviderRequestError(
        `Empty Gemini response (finishReason=${candidate?.finishReason ?? "unknown"})`,
        502,
        true,
        "provider_unavailable"
      );
    }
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

    const effectiveSystemPrompt =
      expectJson && !/\bjson\b/i.test(systemPrompt)
        ? `${systemPrompt} Return valid JSON only.`
        : systemPrompt;

    const postChat = async (useJsonObjectFormat: boolean) =>
      fetch(endpoint, {
        method: "POST",
        headers,
        signal: AbortSignal.timeout(timeoutMs),
        body: JSON.stringify({
          model: provider.model,
          temperature: 0.35,
          max_tokens: maxTokens,
          ...(expectJson && useJsonObjectFormat && provider.id === "groq"
            ? { response_format: { type: "json_object" } }
            : {}),
          messages: [
            { role: "system", content: effectiveSystemPrompt },
            { role: "user", content: userPrompt },
          ],
        }),
      });

    let res = await postChat(true);
    if (!res.ok && res.status === 400 && expectJson && provider.id === "groq") {
      const snippet = await readSanitizedResponseError(res);
      if (/response_format|json_object/i.test(snippet)) {
        res = await postChat(false);
      } else {
        throw new ProviderRequestError(
          `${provider.id} HTTP ${res.status}: ${snippet}`,
          res.status,
          false,
          classifyHttpFailureReason(res.status, snippet)
        );
      }
    }

    if (!res.ok) {
      const snippet = await readSanitizedResponseError(res);
      const reason = classifyHttpFailureReason(res.status, snippet);
      throw new ProviderRequestError(
        `${provider.id} HTTP ${res.status}: ${snippet}`,
        res.status,
        reason !== "http_401" && reason !== "http_403",
        reason
      );
    }

    const json = (await res.json()) as {
      choices?: Array<{
        finish_reason?: string;
        message?: { content?: string | null };
      }>;
    };
    const text = json.choices?.[0]?.message?.content ?? "";
    if (json.choices?.[0]?.finish_reason === "length" && expectJson) {
      try {
        JSON.parse(extractJsonText(text));
      } catch {
        throw new ProviderRequestError(
          `${provider.id} output truncated before completing JSON`,
          200,
          true,
          "invalid_json"
        );
      }
    }
    if (!text.trim()) {
      throw new ProviderRequestError(
        `Empty ${provider.id} response`,
        502,
        true,
        "provider_unavailable"
      );
    }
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
    signal: AbortSignal.timeout(timeoutMs),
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
    const snippet = await readSanitizedResponseError(res);
    const reason = classifyHttpFailureReason(res.status, snippet);
    throw new ProviderRequestError(
      `Cloudflare HTTP ${res.status}: ${snippet}`,
      res.status,
      reason !== "http_401" && reason !== "http_403",
      reason
    );
  }
  const json = (await res.json()) as { result?: { response?: string }; response?: string };
  const text = json.result?.response ?? json.response ?? "";
  if (!text.trim()) {
    throw new ProviderRequestError(
      "Empty Cloudflare response",
      502,
      true,
      "provider_unavailable"
    );
  }
  return text;
}

async function executeWithModelFallback<T>(
  provider: ProviderConfig,
  fn: (effectiveProvider: ProviderConfig, effectiveTimeoutMs: number) => Promise<T>,
  options: {
    perCallTimeoutMs: number;
    deadlineAt: number;
    onAttemptModel?: (model: string) => void;
    recordAttempt?: (attempt: ProviderAttemptLog) => void;
  }
): Promise<{ value: T; modelUsed: string }> {
  const providerCooldown = getActiveCooldown(`${provider.id}:__ALL__`);
  if (providerCooldown) {
    throw new ProviderRequestError(
      `${provider.id} skipped (recent ${providerCooldown.reasonCode})`,
      providerCooldown.reasonCode === "http_401"
        ? 401
        : providerCooldown.reasonCode === "http_403"
          ? 403
          : 429,
      false,
      providerCooldown.reasonCode
    );
  }

  const allModels = [
    provider.model,
    ...(provider.fallbackModels ?? []).filter((m) => Boolean(m) && m !== provider.model),
  ];

  const eligibleModels = allModels.filter(
    (m) => !getActiveCooldown(`${provider.id}:${m}`)
  );

  if (eligibleModels.length === 0) {
    const firstCooldown = getActiveCooldown(`${provider.id}:${allModels[0] ?? provider.model}`);
    const reason = firstCooldown?.reasonCode ?? "quota_exceeded";
    setCooldown(`${provider.id}:__ALL__`, PROVIDER_COOLDOWN_MS, reason);
    throw new ProviderRequestError(
      `All ${provider.id} models are in cooldown (${reason})`,
      reason === "http_404" ? 404 : 429,
      false,
      reason
    );
  }

  let lastError: unknown;
  let all429OrQuota = true;

  for (let i = 0; i < eligibleModels.length; i++) {
    const model = eligibleModels[i]!;
    const remainingMs = options.deadlineAt - Date.now();
    if (remainingMs < 1200) {
      throw new ProviderRequestError(
        `${provider.id} overall execution budget exhausted`,
        408,
        false,
        "timeout"
      );
    }

    const callTimeoutMs = Math.max(1000, Math.min(options.perCallTimeoutMs, remainingMs));
    options.onAttemptModel?.(model);
    const attemptStart = Date.now();

    try {
      const value = await fn({ ...provider, model }, callTimeoutMs);
      return { value, modelUsed: model };
    } catch (err) {
      lastError = err;
      const reasonCode = classifyRuntimeErrorReason(err);
      const statusCode = err instanceof ProviderRequestError ? err.statusCode : undefined;
      const elapsed = Date.now() - attemptStart;

      // Auth/permission failures apply to the API key as a whole — skip remaining models on this provider
      if (reasonCode === "http_401" || reasonCode === "http_403") {
        setCooldown(`${provider.id}:__ALL__`, AUTH_COOLDOWN_MS, reasonCode);
        throw err;
      }

      if (reasonCode === "http_404") {
        all429OrQuota = false;
        setCooldown(`${provider.id}:${model}`, MODEL_COOLDOWN_MS, "http_404");
      } else if (reasonCode === "http_429" || reasonCode === "quota_exceeded") {
        setCooldown(`${provider.id}:${model}`, PROVIDER_COOLDOWN_MS, reasonCode);
      } else {
        all429OrQuota = false;
      }

      const canTryNextModel =
        (reasonCode === "http_404" ||
          reasonCode === "http_429" ||
          reasonCode === "quota_exceeded" ||
          reasonCode === "provider_unavailable") &&
        i < eligibleModels.length - 1 &&
        options.deadlineAt - Date.now() >= 2000;

      if (!canTryNextModel) {
        if (
          all429OrQuota &&
          (reasonCode === "http_429" || reasonCode === "quota_exceeded") &&
          i === eligibleModels.length - 1
        ) {
          setCooldown(`${provider.id}:__ALL__`, PROVIDER_COOLDOWN_MS, reasonCode);
        }
        throw err;
      }

      options.recordAttempt?.({
        provider: provider.id,
        model,
        ok: false,
        statusCode,
        reasonCode,
        error: sanitizeAiErrorText(err instanceof Error ? err.message : String(err)),
        latencyMs: elapsed,
      });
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
  deadlineAt?: number;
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
    reasonCode: AiFailureReasonCode;
    attemptsSummary: string;
  }
> {
  const providers = params.providersOverride ?? getConfiguredAiProviders();
  const env = getServerEnv();
  const timeoutMs = params.timeoutMs ?? env.AI_TIMEOUT_MS;
  const deadlineAt = params.deadlineAt ?? Date.now() + env.AI_OVERALL_BUDGET_MS;
  const maxTokens = params.maxTokens ?? 4096;
  const attempts: ProviderAttemptLog[] = [];
  let retriesCount = 0;

  if (providers.length === 0) {
    return {
      ok: false,
      retriesCount: 0,
      attempts,
      errorCode: "NO_AI_PROVIDERS_CONFIGURED",
      reasonCode: "missing_key",
      attemptsSummary: "No live AI API keys configured.",
    };
  }

  const geminiSchema = buildGeminiResponseJsonSchema(params.schema as z.ZodType<unknown>);

  for (const provider of providers) {
    if (deadlineAt - Date.now() < 1200) {
      attempts.push({
        provider: provider.id,
        model: provider.model,
        ok: false,
        statusCode: 408,
        reasonCode: "timeout",
        error: "Overall AI execution budget exhausted before calling provider",
        latencyMs: 0,
      });
      break;
    }

    const start = Date.now();
    let currentModel = provider.model;
    try {
      const firstAttempt = await executeWithModelFallback(
        provider,
        (effectiveProvider, effectiveTimeoutMs) =>
          callSingleProviderText({
            provider: effectiveProvider,
            systemPrompt: params.systemPrompt,
            userPrompt: params.userPrompt,
            expectJson: true,
            responseJsonSchema:
              effectiveProvider.id === "gemini" ? geminiSchema : undefined,
            timeoutMs: effectiveTimeoutMs,
            maxTokens,
          }),
        {
          perCallTimeoutMs: timeoutMs,
          deadlineAt,
          onAttemptModel: (model) => {
            currentModel = model;
          },
          recordAttempt: (a) => attempts.push(a),
        }
      );

      const firstParsedResult = parseAndValidate(firstAttempt.value, params.schema);
      if (firstParsedResult.ok) {
        attempts.push({
          provider: provider.id,
          model: firstAttempt.modelUsed,
          ok: true,
          reasonCode: "ok",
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

      if (deadlineAt - Date.now() < 2000) {
        attempts.push({
          provider: provider.id,
          model: firstAttempt.modelUsed,
          ok: false,
          reasonCode: firstParsedResult.reasonCode,
          error: `Validation failed (${firstParsedResult.reasonCode}) with insufficient budget to retry`,
          latencyMs: Date.now() - start,
        });
        continue;
      }

      // Strict Zod / JSON retry ONCE with validation error feedback appended
      retriesCount += 1;
      const retryPrompt = [
        params.userPrompt,
        "",
        `Your previous JSON output failed validation (${firstParsedResult.reasonCode}): ${firstParsedResult.errorSummary}.`,
        "Fix ONLY those issues and return strictly valid JSON matching the exact schema with no markdown code fences.",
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
        (effectiveProvider, effectiveTimeoutMs) =>
          callSingleProviderText({
            provider: effectiveProvider,
            systemPrompt: params.systemPrompt,
            userPrompt: retryPrompt,
            expectJson: true,
            responseJsonSchema:
              effectiveProvider.id === "gemini" ? geminiSchema : undefined,
            timeoutMs: effectiveTimeoutMs,
            maxTokens,
          }),
        {
          perCallTimeoutMs: timeoutMs,
          deadlineAt,
          onAttemptModel: (model) => {
            currentModel = model;
          },
        }
      );

      const secondParsedResult = parseAndValidate(secondAttempt.value, params.schema);
      if (secondParsedResult.ok) {
        attempts.push({
          provider: provider.id,
          model: secondAttempt.modelUsed,
          ok: true,
          reasonCode: "ok",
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
        reasonCode: secondParsedResult.reasonCode,
        error: `Validation failed after retry: ${secondParsedResult.errorSummary}`,
        latencyMs: Date.now() - start,
      });
    } catch (err) {
      const statusCode = err instanceof ProviderRequestError ? err.statusCode : undefined;
      const reasonCode = classifyRuntimeErrorReason(err);
      const msg = sanitizeAiErrorText(
        err instanceof Error ? err.message : "Unknown upstream AI failure"
      );
      attempts.push({
        provider: provider.id,
        model: currentModel,
        ok: false,
        statusCode,
        reasonCode,
        error: msg,
        latencyMs: Date.now() - start,
      });
    }
  }

  const lastAttempt = attempts[attempts.length - 1];
  const primaryReason = lastAttempt?.reasonCode && lastAttempt.reasonCode !== "ok"
    ? lastAttempt.reasonCode
    : "provider_unavailable";

  return {
    ok: false,
    retriesCount,
    attempts,
    errorCode: primaryReason,
    reasonCode: primaryReason,
    attemptsSummary: formatSanitizedAttemptSummary(attempts),
  };
}

export function parseAndValidate<T>(
  raw: string,
  schema: z.ZodType<T>
):
  | { ok: true; data: T }
  | { ok: false; reasonCode: "invalid_json" | "schema_invalid"; errorSummary: string } {
  let jsonValue: unknown;
  try {
    const cleaned = extractJsonText(raw);
    jsonValue = JSON.parse(cleaned);
  } catch (err) {
    return {
      ok: false,
      reasonCode: "invalid_json",
      errorSummary: `Invalid JSON (${err instanceof Error ? err.message : "parse error"})`,
    };
  }

  const parsed = schema.safeParse(jsonValue);
  if (parsed.success) {
    return { ok: true, data: parsed.data };
  }
  const summary = parsed.error.issues
    .slice(0, 6)
    .map((i) => `${i.path.join(".") || "root"}: ${i.message}`)
    .join("; ");
  return { ok: false, reasonCode: "schema_invalid", errorSummary: summary };
}

export async function streamTextWithFailover(params: {
  systemPrompt: string;
  userPrompt: string;
  onDelta: (chunk: string) => void;
  timeoutMs?: number;
  deadlineAt?: number;
  maxTokens?: number;
  providersOverride?: ProviderConfig[];
}): Promise<
  | {
    ok: true;
    fullText: string;
    providerUsed: FreeAiProviderId;
    modelUsed: string;
    attempts: ProviderAttemptLog[];
  }
  | {
    ok: false;
    errorCode: string;
    reasonCode: AiFailureReasonCode;
    attempts: ProviderAttemptLog[];
    attemptsSummary: string;
  }
> {
  const providers = params.providersOverride ?? getConfiguredAiProviders();
  if (providers.length === 0) {
    return {
      ok: false,
      errorCode: "NO_AI_PROVIDERS_CONFIGURED",
      reasonCode: "missing_key",
      attempts: [],
      attemptsSummary: "No live AI API keys configured.",
    };
  }

  const env = getServerEnv();
  const timeoutMs = params.timeoutMs ?? env.AI_TIMEOUT_MS;
  const deadlineAt = params.deadlineAt ?? Date.now() + env.AI_OVERALL_BUDGET_MS;
  const maxTokens = params.maxTokens ?? 2048;
  const attempts: ProviderAttemptLog[] = [];

  for (const provider of providers) {
    if (deadlineAt - Date.now() < 1200) {
      attempts.push({
        provider: provider.id,
        model: provider.model,
        ok: false,
        statusCode: 408,
        reasonCode: "timeout",
        error: "Overall AI execution budget exhausted before streaming",
        latencyMs: 0,
      });
      break;
    }

    const start = Date.now();
    let currentModel = provider.model;
    try {
      const { value: fullText, modelUsed } = await executeWithModelFallback(
        provider,
        (effectiveProvider, effectiveTimeoutMs) =>
          streamSingleProvider({
            provider: effectiveProvider,
            systemPrompt: params.systemPrompt,
            userPrompt: params.userPrompt,
            onDelta: params.onDelta,
            timeoutMs: effectiveTimeoutMs,
            maxTokens,
          }),
        {
          perCallTimeoutMs: timeoutMs,
          deadlineAt,
          onAttemptModel: (model) => {
            currentModel = model;
          },
          recordAttempt: (a) => attempts.push(a),
        }
      );

      if (fullText.trim()) {
        attempts.push({
          provider: provider.id,
          model: modelUsed,
          ok: true,
          reasonCode: "ok",
          latencyMs: Date.now() - start,
        });
        return {
          ok: true,
          fullText,
          providerUsed: provider.id,
          modelUsed,
          attempts,
        };
      }

      attempts.push({
        provider: provider.id,
        model: modelUsed,
        ok: false,
        statusCode: 502,
        reasonCode: "provider_unavailable",
        error: "Provider returned empty stream response",
        latencyMs: Date.now() - start,
      });
    } catch (err) {
      const statusCode = err instanceof ProviderRequestError ? err.statusCode : undefined;
      const reasonCode = classifyRuntimeErrorReason(err);
      attempts.push({
        provider: provider.id,
        model: currentModel,
        ok: false,
        statusCode,
        reasonCode,
        error: sanitizeAiErrorText(err instanceof Error ? err.message : String(err)),
        latencyMs: Date.now() - start,
      });
    }
  }

  const last = attempts[attempts.length - 1];
  const primaryReason =
    last?.reasonCode && last.reasonCode !== "ok" ? last.reasonCode : "provider_unavailable";

  return {
    ok: false,
    errorCode: primaryReason,
    reasonCode: primaryReason,
    attempts,
    attemptsSummary: formatSanitizedAttemptSummary(attempts),
  };
}

async function streamSingleProvider(params: {
  provider: ProviderConfig;
  systemPrompt: string;
  userPrompt: string;
  onDelta: (chunk: string) => void;
  timeoutMs: number;
  maxTokens: number;
}): Promise<string> {
  const { provider, systemPrompt, userPrompt, onDelta, timeoutMs, maxTokens } = params;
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
        generationConfig: { temperature: 0.4, maxOutputTokens: maxTokens },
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
        max_tokens: maxTokens,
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
        max_tokens: maxTokens,
      }),
    });
  }

  if (!res.ok) {
    const snippet = await readSanitizedResponseError(res);
    const reason = classifyHttpFailureReason(res.status, snippet);
    throw new ProviderRequestError(
      `${provider.id} HTTP ${res.status}: ${snippet}`,
      res.status,
      reason !== "http_401" && reason !== "http_403",
      reason
    );
  }

  if (!res.body) {
    throw new ProviderRequestError(
      `No stream body from ${provider.id}`,
      502,
      true,
      "provider_unavailable"
    );
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let full = "";

  const processLine = (rawLine: string) => {
    const line = rawLine.trim();
    if (!line.startsWith("data:")) return;
    const dataStr = line.slice(5).trim();
    if (!dataStr || dataStr === "[DONE]") return;
    try {
      const chunkJson = JSON.parse(dataStr) as Record<string, unknown>;
      const delta = extractDeltaToken(provider.id, chunkJson);
      if (delta) {
        full += delta;
        onDelta(delta);
      }
    } catch {
      // Partial or non-delta SSE metadata line ignored
    }
  };

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";
    for (const rawLine of lines) {
      processLine(rawLine);
    }
  }
  buffer += decoder.decode();
  if (buffer.trim()) {
    for (const trailing of buffer.split("\n")) {
      processLine(trailing);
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
