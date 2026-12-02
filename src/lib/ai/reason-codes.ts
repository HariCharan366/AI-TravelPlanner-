export type AiFailureReasonCode =
  | "missing_key"
  | "http_401"
  | "http_403"
  | "http_404"
  | "http_429"
  | "timeout"
  | "invalid_json"
  | "schema_invalid"
  | "quota_exceeded"
  | "daily_limit_reached"
  | "quota_db_error"
  | "provider_unavailable";

const USER_FRIENDLY_REASONS: Record<AiFailureReasonCode, string> = {
  missing_key: "No live AI API keys are configured in this environment.",
  http_401: "Configured AI provider key was rejected (HTTP 401 unauthorized).",
  http_403: "Configured AI provider denied access or permissions (HTTP 403).",
  http_404: "Configured AI model was not found or retired on the provider endpoint (HTTP 404).",
  http_429: "Free-tier AI rate limit was reached temporarily (HTTP 429).",
  quota_exceeded: "Free-tier AI quota is exhausted on configured provider(s).",
  daily_limit_reached: "Daily shared AI safety request cap was reached.",
  quota_db_error: "Database unavailable while verifying the shared daily AI quota ledger.",
  timeout: "AI provider exceeded the safe execution time budget before finishing.",
  invalid_json: "AI response was truncated or not valid JSON.",
  schema_invalid: "AI output failed strict schedule/budget schema validation after retry.",
  provider_unavailable: "Upstream AI provider returned an unexpected server or network error.",
};

/**
 * Strips API keys, Bearer tokens, and excessive whitespace from any error text before logging or returning.
 */
export function sanitizeAiErrorText(raw: string | null | undefined, maxLength = 160): string {
  if (!raw) return "";
  return raw
    .replace(/AIza[0-9A-Za-z_-]{10,}/g, "[redacted-key]")
    .replace(/gsk_[0-9A-Za-z_-]{10,}/g, "[redacted-key]")
    .replace(/sk-[a-zA-Z0-9_-]{10,}/g, "[redacted-key]")
    .replace(/Bearer\s+[^\s"']+/gi, "Bearer [redacted]")
    .replace(/postgresql:\/\/[^\s"']+/gi, "postgresql://[redacted]")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLength);
}

/**
 * Maps an HTTP response status code and optional body snippet to a sanitized AI failure reason code.
 */
export function classifyHttpFailureReason(
  status: number | undefined,
  bodySnippet?: string
): AiFailureReasonCode {
  if (status === 401) return "http_401";
  if (status === 403) return "http_403";
  if (status === 404) return "http_404";
  if (status === 429) {
    const lower = (bodySnippet ?? "").toLowerCase();
    if (
      lower.includes("quota") ||
      lower.includes("exhausted") ||
      lower.includes("resource_exhausted") ||
      lower.includes("exceeded") ||
      lower.includes("credit")
    ) {
      return "quota_exceeded";
    }
    return "http_429";
  }
  if (status === 408 || status === 504) return "timeout";
  return "provider_unavailable";
}

/**
 * Classifies runtime errors (timeouts, abort signals, or network failures) into standard reason codes.
 */
export function classifyRuntimeErrorReason(err: unknown): AiFailureReasonCode {
  if (err && typeof err === "object") {
    const rec = err as { name?: string; reasonCode?: AiFailureReasonCode; statusCode?: number; message?: string };
    if (rec.reasonCode) return rec.reasonCode;
    if (rec.name === "TimeoutError" || rec.name === "AbortError") return "timeout";
    if (typeof rec.statusCode === "number") {
      return classifyHttpFailureReason(rec.statusCode, rec.message);
    }
    if (typeof rec.message === "string" && /timed?\s*out|abort/i.test(rec.message)) {
      return "timeout";
    }
  }
  return "provider_unavailable";
}

export function describeAiReasonCode(code: string | null | undefined): string {
  if (!code) {
    return "Built-in deterministic planner was used.";
  }
  if (code in USER_FRIENDLY_REASONS) {
    return USER_FRIENDLY_REASONS[code as AiFailureReasonCode];
  }
  if (code === "USER_AI_RATE_LIMITED") {
    return "Per-user AI request rate limit reached briefly; built-in planner handled this request.";
  }
  if (code === "DAILY_GLOBAL_AI_QUOTA_REACHED") {
    return USER_FRIENDLY_REASONS.daily_limit_reached;
  }
  if (code === "NO_AI_KEYS_CONFIGURED") {
    return USER_FRIENDLY_REASONS.missing_key;
  }
  if (code === "CRITIC_VALIDATION_FAILED") {
    return "AI plan failed travel sanity/budget checks after targeted re-planning.";
  }
  return `Built-in deterministic fallback triggered (${sanitizeAiErrorText(code, 80)}).`;
}

export function formatSanitizedAttemptSummary(
  attempts: Array<{
    provider: string;
    model: string;
    ok: boolean;
    statusCode?: number;
    reasonCode?: string;
  }>
): string {
  if (attempts.length === 0) return "";
  return attempts
    .filter((a) => !a.ok)
    .map((a) => `${a.provider}(${a.model}): ${a.reasonCode ?? (a.statusCode ? `http_${a.statusCode}` : "failed")}`)
    .join("; ");
}
