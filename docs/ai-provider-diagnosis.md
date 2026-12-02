# AI Provider Diagnosis Report — TravelMate AI

**Diagnosis Date:** 2026-12-03 (`2026-12-02T21:17Z`)  
**Scope Note:** Local diagnostics below ran against the local `.env` configuration and local PostgreSQL (`localhost:51214`). Production Vercel environment variables (`GEMINI_API_KEY`, `GROQ_API_KEY`, and any Vercel `GEMINI_MODEL` / `GROQ_MODEL` overrides) live separately in the Vercel dashboard and cannot be read directly from local `.env`.

---

## 1. Local Environment Credential Check
- `GEMINI_API_KEY`: **Configured** in local `.env` (value redacted; `len=53`).
- `GROQ_API_KEY`: **Not set** in local `.env` (reported present in Vercel production via `GET /api/health` -> `configuredAiProviders: ["gemini", "groq"]`).
- `OPENROUTER_API_KEY` / `CLOUDFLARE_API_TOKEN`: Not set locally.

---

## 2. Live Gemini API Diagnostic Results (`scripts/check-ai-providers.ts`)
Queried `GET https://generativelanguage.googleapis.com/v1beta/models` with `x-goog-api-key` -> **HTTP 200**, returning **49 `generateContent` models** (**23 Flash candidates**).

Tested non-TTS/non-image Flash models via `POST /v1beta/models/{model}:generateContent` (`"Say hi"`):

| Model ID | HTTP Status | Outcome | Observed Reason |
| --- | --- | --- | --- |
| `gemini-2.5-flash` *(previous prod default)* | `404` | Failure | `http_404` — model not found or retired on endpoint |
| `gemini-2.5-flash-lite` | `404` | Failure | `http_404` — model not found or retired on endpoint |
| `gemini-3.8-flash` *(commit `7e182f7` default)* | `429` | Failure | `http_429` — quota / rate limit exhausted |
| `gemini-3.5-flash-lite` | `200` | **Success** | `finishReason=STOP` (verified working + `responseJsonSchema` `200 OK`) |
| `gemini-3.1-flash-lite` | `200` | **Success** | `finishReason=STOP` (verified working + `responseJsonSchema` `200 OK`) |
| `gemini-3.1-flash-lite-preview` | `200` | **Success** | `finishReason=STOP` |
| `gemini-flash-lite-latest` | `200` | **Success** | `finishReason=STOP` (verified working + `responseJsonSchema` `200 OK`) |
| `gemini-3.5-flash` | `503` | Failure | `http_503` — transient high demand (`UNAVAILABLE`) |
| `gemini-3-flash-preview` | `503` | Failure | `http_503` — transient high demand (`UNAVAILABLE`) |
| `gemini-flash-latest` | `429` | Failure | `http_429` — quota / rate limit exhausted |
| `gemini-3.7-flash` | `429` | Failure | `http_429` — quota / rate limit exhausted |
| `gemini-3.6-flash` | `N/A` | Failure | `timeout` (>15s on `"Say hi"`) |
| `gemini-omni-flash-preview` / `1.1` / `1.2` | `429` | Failure | `http_429` — quota / rate limit exhausted |

---

## 3. Groq Provider Diagnostic & Lifecycle Findings
- **Local `.env` run**: `GROQ_API_KEY` is unset locally (`SKIPPED: missing_key`).
- **Production Vercel context**: Vercel reports `GROQ_API_KEY` configured (`configuredAiProviders: ["gemini", "groq"]`).
- **Critical deprecation root cause identified via official Groq documentation (`console.groq.com/docs/deprecations`)**:
  - TravelMate AI defaulted `GROQ_MODEL` to **`llama-3.3-70b-versatile`** (with no Groq fallback model chain), and both `llama-3.3-70b-versatile` and `llama-3.1-8b-instant` were deprecated on June 17, 2026 and shut down on August 16, 2026 for developer/free tiers!
  - Official Groq active production replacements: **`openai/gpt-oss-120b`** and **`openai/gpt-oss-20b`** (plus **`qwen/qwen3.8-27b`** and dynamic active-model fallback via `/openai/v1/models` on `404`!).

---

## 4. Root Causes Summary ("Grounded Deterministic Fallback" in Production)
1. **Retired / exhausted primary models on BOTH providers**:
   - Production Gemini pointed at `gemini-2.5-flash` (`HTTP 404` retired) before `7e182f7`, or `gemini-3.8-flash` (`HTTP 429` exhausted), rather than the verified `200 OK` free-tier Flash-Lite chain (`gemini-3.5-flash-lite` -> `gemini-3.1-flash-lite` -> `gemini-flash-lite-latest`).
   - Production Groq pointed at shutdown `llama-3.3-70b-versatile` (`HTTP 404`) with zero Groq fallback list (`openai/gpt-oss-120b`, `openai/gpt-oss-20b`, etc.).
2. **Tight 12s per-call timeout & missing `maxDuration` / multi-stage serial overhead**:
   - `AI_TIMEOUT_MS` defaulted to `12000` (12s), causing complex itinerary Builder responses (`10.6s–13.8s`) to abort (`timeout` -> fallback), and `/api/trips` & `/api/trips/[tripId]/assistant` lacked `maxDuration` and an overall fallback execution budget.
3. **Silent error swallowing in `advisor.ts`, `streamTextWithFailover`, and `reserveGlobalAiQuota`**:
   - Errors (`401`, `403`, `404`, `429`, `timeout`, `invalid_json`, `schema_invalid`, `quota_db_error`) were swallowed without propagating structured `fallbackReason` codes or showing diagnostic transparency in the UI.
4. **Silent `quota_db_error` risk in `reserveGlobalAiQuota`**:
   - Any transient Prisma/Neon error in `reserveGlobalAiQuota` returned `{ allowed: false }`, triggering `"Grounded Deterministic Fallback"` identically to quota exhaustion.

---

## 5. Post-Fix Local End-to-End Live Gemini Verification (`2026-12-03`)
- **`npx tsx scripts/check-ai-providers.ts`**: Confirmed `gemini-3.5-flash-lite`, `gemini-3.1-flash-lite`, `gemini-3.1-flash-lite-preview`, and `gemini-flash-lite-latest` all return `HTTP 200` (`finishReason=STOP`); `GROQ_API_KEY` remains unset locally (`SKIPPED: missing_key`).
- **Authorized `GET /api/health/ai` probe (local handler)**: `HTTP 200`, `ok: true`, `fallbackActive: false`, `provider="gemini"`, `modelUsed="gemini-3.5-flash-lite"`, `latencyMs: 566`.
- **Live Trip Generation (`generateAndSaveTrip`, 2-day Jaipur budget trip -> local Postgres)**: `wallMs: 7232` (`7.2s`), `days: 2`, `expenses: 7`, `providerUsed="gemini"`, `modelUsed="gemini-3.5-flash-lite"`, `fallbackUsed: false`, `TripGenerationMetadata.errorCode: null`.
- **Live Grounded Advisor Q&A (`runGroundedAdvisor`)**: `wallMs: 1152` (`1.15s`), `providerUsed="gemini"`, `modelUsed="gemini-3.5-flash-lite"`, `fallbackUsed: false`, `answerChars: 560`.
- **Production Vercel caveat**: Vercel deployment still requires merging/deploying `fix/ai-fallback` and verifying Vercel dashboard `GEMINI_MODEL` / `GROQ_MODEL` env vars do not override defaults to retired/exhausted models.
