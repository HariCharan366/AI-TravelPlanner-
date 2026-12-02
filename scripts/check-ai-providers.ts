import "dotenv/config";

interface DiagnosticRecord {
  provider: "gemini" | "groq";
  check: string;
  model: string;
  httpStatus: number | null;
  outcome: "SUCCESS" | "FAILURE" | "SKIPPED";
  reason: string;
}

function sanitizeErrorText(raw: string): string {
  return raw
    .replace(/AIza[0-9A-Za-z_-]{10,}/g, "[redacted-key]")
    .replace(/gsk_[0-9A-Za-z_-]{10,}/g, "[redacted-key]")
    .replace(/Bearer\s+[^\s"']+/gi, "Bearer [redacted]")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 180);
}

function classifyHttpError(status: number, bodyText: string): string {
  const lower = bodyText.toLowerCase();
  if (status === 401) return "http_401 (invalid or missing credential)";
  if (status === 403) return "http_403 (forbidden / API not enabled / quota permission)";
  if (status === 404) return "http_404 (model not found or retired on endpoint)";
  if (status === 429) {
    return lower.includes("quota") || lower.includes("exhausted")
      ? "http_429 (quota/rate limit exhausted)"
      : "http_429 (rate limited)";
  }
  const cleanSnippet = sanitizeErrorText(bodyText);
  return `http_${status}${cleanSnippet ? `: ${cleanSnippet}` : ""}`;
}

async function inspectGemini(records: DiagnosticRecord[]): Promise<{
  availableFlashModels: string[];
  allGenerateModels: string[];
  configuredModel: string;
}> {
  const apiKey = process.env.GEMINI_API_KEY?.trim() ?? "";
  const configuredModel = process.env.GEMINI_MODEL?.trim() || "(unset -> default)";

  if (!apiKey) {
    records.push({
      provider: "gemini",
      check: "credential_and_models",
      model: configuredModel,
      httpStatus: null,
      outcome: "SKIPPED",
      reason: "missing_key (GEMINI_API_KEY is not set in local environment)",
    });
    return { availableFlashModels: [], allGenerateModels: [], configuredModel };
  }

  let allGenerateModels: string[] = [];
  let availableFlashModels: string[] = [];

  try {
    const modelsRes = await fetch("https://generativelanguage.googleapis.com/v1beta/models", {
      method: "GET",
      headers: { "x-goog-api-key": apiKey },
      signal: AbortSignal.timeout(15000),
    });

    if (!modelsRes.ok) {
      const errText = await modelsRes.text().catch(() => "");
      records.push({
        provider: "gemini",
        check: "list_models",
        model: "v1beta/models",
        httpStatus: modelsRes.status,
        outcome: "FAILURE",
        reason: classifyHttpError(modelsRes.status, errText),
      });
    } else {
      const json = (await modelsRes.json()) as {
        models?: Array<{
          name?: string;
          supportedGenerationMethods?: string[];
        }>;
      };
      allGenerateModels = (json.models ?? [])
        .filter((m) => m.supportedGenerationMethods?.includes("generateContent"))
        .map((m) => (m.name ?? "").replace(/^models\//, ""))
        .filter(Boolean);

      availableFlashModels = allGenerateModels.filter((m) => /flash/i.test(m));

      records.push({
        provider: "gemini",
        check: "list_models",
        model: `${allGenerateModels.length} generateContent (${availableFlashModels.length} flash)`,
        httpStatus: modelsRes.status,
        outcome: "SUCCESS",
        reason: `Flash candidates: ${availableFlashModels.join(", ") || "none"}`,
      });
    }
  } catch (err) {
    records.push({
      provider: "gemini",
      check: "list_models",
      model: "v1beta/models",
      httpStatus: null,
      outcome: "FAILURE",
      reason: err instanceof Error && err.name === "TimeoutError" ? "timeout" : sanitizeErrorText(String(err)),
    });
  }

  // Test configured model + all non-TTS/non-image Flash models discovered
  const textFlashCandidates = availableFlashModels.filter(
    (m) => !/(tts|image|robotics|computer-use|audio)/i.test(m)
  );
  const modelsToTest = Array.from(
    new Set([
      ...(process.env.GEMINI_MODEL?.trim() ? [process.env.GEMINI_MODEL.trim()] : ["gemini-3.8-flash"]),
      "gemini-3.5-flash-lite",
      "gemini-2.5-flash",
      "gemini-2.5-flash-lite",
      ...textFlashCandidates,
    ])
  );

  for (const model of modelsToTest) {
    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
        model
      )}:generateContent`;
      const genRes = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": apiKey,
        },
        signal: AbortSignal.timeout(15000),
        body: JSON.stringify({
          contents: [{ role: "user", parts: [{ text: "Say hi" }] }],
          generationConfig: { maxOutputTokens: 32, temperature: 0.2 },
        }),
      });

      if (!genRes.ok) {
        const errText = await genRes.text().catch(() => "");
        records.push({
          provider: "gemini",
          check: "generate_say_hi",
          model,
          httpStatus: genRes.status,
          outcome: "FAILURE",
          reason: classifyHttpError(genRes.status, errText),
        });
      } else {
        const payload = (await genRes.json()) as {
          candidates?: Array<{
            finishReason?: string;
            content?: { parts?: Array<{ text?: string }> };
          }>;
        };
        const text =
          payload.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("").trim() ?? "";
        const finishReason = payload.candidates?.[0]?.finishReason ?? "unknown";
        records.push({
          provider: "gemini",
          check: "generate_say_hi",
          model,
          httpStatus: genRes.status,
          outcome: text.length > 0 ? "SUCCESS" : "FAILURE",
          reason:
            text.length > 0
              ? `ok (finishReason=${finishReason})`
              : `empty_output (finishReason=${finishReason})`,
        });
      }
    } catch (err) {
      records.push({
        provider: "gemini",
        check: "generate_say_hi",
        model,
        httpStatus: null,
        outcome: "FAILURE",
        reason:
          err instanceof Error && err.name === "TimeoutError"
            ? "timeout"
            : sanitizeErrorText(String(err)),
      });
    }
  }

  return { availableFlashModels, allGenerateModels, configuredModel };
}

async function inspectGroq(records: DiagnosticRecord[]): Promise<{
  availableModels: string[];
  configuredModel: string;
}> {
  const apiKey = process.env.GROQ_API_KEY?.trim() ?? "";
  const configuredModel = process.env.GROQ_MODEL?.trim() || "(unset -> default)";

  if (!apiKey) {
    records.push({
      provider: "groq",
      check: "credential_and_models",
      model: configuredModel,
      httpStatus: null,
      outcome: "SKIPPED",
      reason: "missing_key (GROQ_API_KEY is not set in local .env; Vercel production has it separately)",
    });
    return { availableModels: [], configuredModel };
  }

  let availableModels: string[] = [];
  try {
    const res = await fetch("https://api.groq.com/openai/v1/models", {
      method: "GET",
      headers: { Authorization: `Bearer ${apiKey}` },
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      records.push({
        provider: "groq",
        check: "list_models",
        model: "openai/v1/models",
        httpStatus: res.status,
        outcome: "FAILURE",
        reason: classifyHttpError(res.status, errText),
      });
    } else {
      const json = (await res.json()) as { data?: Array<{ id?: string; active?: boolean }> };
      availableModels = (json.data ?? [])
        .filter((m) => m.active !== false && Boolean(m.id))
        .map((m) => m.id!)
        .sort();
      records.push({
        provider: "groq",
        check: "list_models",
        model: `${availableModels.length} active models`,
        httpStatus: res.status,
        outcome: "SUCCESS",
        reason: `Models: ${availableModels.slice(0, 12).join(", ") || "none"}`,
      });
    }
  } catch (err) {
    records.push({
      provider: "groq",
      check: "list_models",
      model: "openai/v1/models",
      httpStatus: null,
      outcome: "FAILURE",
      reason:
        err instanceof Error && err.name === "TimeoutError"
          ? "timeout"
          : sanitizeErrorText(String(err)),
    });
  }

  const modelsToTest = Array.from(
    new Set([
      ...(process.env.GROQ_MODEL?.trim() ? [process.env.GROQ_MODEL.trim()] : ["llama-3.3-70b-versatile"]),
      "llama-3.1-8b-instant",
    ])
  );

  for (const model of modelsToTest) {
    try {
      const genRes = await fetch("https://api.groq.com/openai/v1/chat/completions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
        },
        signal: AbortSignal.timeout(15000),
        body: JSON.stringify({
          model,
          max_tokens: 24,
          temperature: 0.2,
          messages: [{ role: "user", content: "Say hi" }],
        }),
      });
      if (!genRes.ok) {
        const errText = await genRes.text().catch(() => "");
        records.push({
          provider: "groq",
          check: "generate_say_hi",
          model,
          httpStatus: genRes.status,
          outcome: "FAILURE",
          reason: classifyHttpError(genRes.status, errText),
        });
      } else {
        const json = (await genRes.json()) as {
          choices?: Array<{ message?: { content?: string | null } }>;
        };
        const text = json.choices?.[0]?.message?.content?.trim() ?? "";
        records.push({
          provider: "groq",
          check: "generate_say_hi",
          model,
          httpStatus: genRes.status,
          outcome: text.length > 0 ? "SUCCESS" : "FAILURE",
          reason: text.length > 0 ? "ok" : "empty_output",
        });
      }
    } catch (err) {
      records.push({
        provider: "groq",
        check: "generate_say_hi",
        model,
        httpStatus: null,
        outcome: "FAILURE",
        reason:
          err instanceof Error && err.name === "TimeoutError"
            ? "timeout"
            : sanitizeErrorText(String(err)),
      });
    }
  }

  return { availableModels, configuredModel };
}

async function main() {
  const records: DiagnosticRecord[] = [];
  await inspectGemini(records);
  await inspectGroq(records);

  console.log("=== Sanitized AI Provider Diagnostics ===");
  for (const r of records) {
    console.log(
      `${r.provider.toUpperCase()} | ${r.check} | model=${r.model} | status=${
        r.httpStatus ?? "N/A"
      } | ${r.outcome} | ${r.reason}`
    );
  }
}

main().catch((err) => {
  console.error("Diagnostic failed:", err instanceof Error ? err.message : "unknown_error");
  process.exit(1);
});
