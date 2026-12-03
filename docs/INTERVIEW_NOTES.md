# TravelMate AI — Interview & Defense Notes

## 12 Likely Engineering & AI System Design Questions

### 1. Why did you build a 4-provider failover chain instead of calling a single AI SDK?
Free AI API tiers enforce strict rate and daily quotas (e.g., Gemini `5–15 RPM`, OpenRouter `:free` `50 RPD`, Groq `1,000 RPD`) and occasionally deprecate models (`HTTP 404`) or throttle (`HTTP 429`/`503`). Abstracting providers behind `generateJsonWithFailover` / `streamTextWithFailover` (`src/lib/ai/providers/adapters.ts`) with automatic model fallback (`gemini-3.5-flash-lite` -> `gemini-3.1-flash-lite` / `gemini-flash-lite-latest` for Gemini; `openai/gpt-oss-120b` -> `openai/gpt-oss-20b` / `qwen/qwen3.8-27b` for Groq), health cooldowns, bounded overall execution budgets, and deterministic reason codes decouples product reliability from any single model or vendor, while keeping our deterministic built-in planner as the final `100%` uptime safety net when zero keys are configured or all quotas are exhausted.

### 2. How do you guarantee LLMs produce valid structured itineraries instead of broken markdown or prose?
Every structured stage validates responses strictly against **Zod v4 schemas** (`aiItineraryPlanSchema`, `aiResearcherOutputSchema`, etc.). If JSON extraction or schema parsing fails, `generateJsonWithFailover` performs **one automated self-correction retry** appending `parsed.error.issues` directly to the prompt so the model fixes only the malformed fields—before failing over to the next provider.

### 3. What does your Critic agent check that Zod schema validation alone misses?
Zod checks **syntactic shape** (types, regex `HH:MM`, array lengths), not **semantic travel sanity**. `validateAndCritiqueItinerary` (`src/lib/ai/critic.ts`) verifies budget-ceiling adherence across all 7 categories, zero duplicate attractions across days, chronological non-overlapping start/end times, `<= 6` stops & `<= 660` active minutes per day, transit arrival/return cutoff windows, and user exclusion constraints (`avoidTerms`), triggering one targeted Re-Plan pass if any check fails.

### 4. How do you prevent prompt injection and PII leaks to third-party free LLM APIs?
In `src/lib/ai/safety.ts`, all user-provided inputs (preferences, notes, origin, advisor questions) pass through `sanitizeUserTextForPrompt` and `stripEmailsAndSecrets` (stripping emails, `sk-`/`AIza`/`gsk_` keys, injection markers, and control characters) and are enclosed inside `<UNTRUSTED_USER_DATA>` delimiters accompanied by strict system instructions (`AI_SAFETY_SYSTEM_RULES`). Zero user `email`, `passwordHash`, or `session` fields are ever serialized into AI payloads.

### 5. Why use an "unapplied preview diff" pattern in the Trip Advisor instead of auto-applying tool calls?
Direct autonomous mutations can quietly overwrite user customizations or inflate trip budgets. Instead, `runGroundedAdvisor` generates an inspectable `AiAdvisorProposalPayload` (`UPDATE_ACTIVITY`, `ADD_ACTIVITY`, `UPDATE_EXPENSE`) verified strictly against the owner's loaded `dayId` and `activityId` set. Changes are only committed inside a `prisma.$transaction` when the user clicks **Apply Changes** on `POST /api/trips/[tripId]/assistant/apply`.

### 6. How do you control free-tier cost and quota exhaustion under abuse or traffic spikes?
Three layers work together:
1. Per-user sliding-window rate limits (`checkRateLimit` on `/api/trips`, `ai-gen:userId`, `assistant`, and `/api/live/*`).
2. A shared PostgreSQL daily counter (`AiUsageDailyCounter` via `reserveGlobalAiQuota`) capping total global LLM calls across users.
3. A 24-hour SHA-256 request deduplication cache (`AiResponseCache`) so identical trip configurations return cached AI plans with zero external API quota consumed.

### 7. What changed in Next.js 16 compared to Next.js 14/15 in this codebase?
Following `AGENTS.md` and `node_modules/next/dist/docs/`, request interception uses **`src/proxy.ts`** (with `export function proxy`) rather than deprecated `middleware.ts`, dynamic route `params` are **Promises** (`await context.params` / `await params` in Server Components and Route Handlers), and `useSyncExternalStore` handles client-only hydration checks cleanly for React 19 ESLint compliance (`react-hooks/set-state-in-effect`).

### 8. How does Open-Meteo weather work when a user books a trip 6 months in the future?
Open-Meteo's live forecast covers 16 days ahead. `getWeatherForTrip` (`src/lib/live/weather.ts`) inspects the trip's dates: dates within 15 days query `/v1/forecast` (cached 6h), while dates further out shift to the identical calendar window from prior years on `archive-api.open-meteo.com/v1/archive` (cached 7d) and badge the UI cleanly as `"Seasonal Archive Reference"`, honoring CC-BY 4.0 attribution.

### 9. Why did you implement Leaflet imperatively instead of installing `react-leaflet`, and how did you handle OSM Nominatim limits?
`react-leaflet` carries a Hippocratic-2.1 license and React 19 double-mount caveats. Using `leaflet` directly (BSD-2-Clause) inside a dynamically imported `ssr: false` client component gives clean lifecycle control (`map.remove()` on unmount) with `next.config.ts` CSP updated specifically for `tile.openstreetmap.org`. Server-side Nominatim lookups run through `scheduleNominatimRequest` (`>= 1,100ms` serialized queue) backed by a 7–30 day `ExternalApiCache` table in PostgreSQL.

### 10. How did you secure the public revocable `/share/[token]` route against IDOR and data leaks?
Tokens are 18-byte `crypto.randomBytes` `base64url` values stored only when enabled (`POST /api/trips/[tripId]/share`, gated by `requireApiUser` + `assertTripOwnership`). `/share/[token]` uses an explicit Prisma `select` projection that omits `userId`, `TripNote`s, `TravelAssistantMessage`s, and `TripGenerationMetadata`, and returns `notFound()` immediately once `DELETE /api/trips/[tripId]/share` clears the token.

### 11. How do you ensure authentication & session security?
Passwords use `@node-rs/argon2` (Argon2id). Sessions store SHA-256 token hashes in Postgres (`Session`) paired with `HttpOnly`, `SameSite=Lax`, `Secure` (in production) cookies, `src/proxy.ts` enforces same-origin `Origin`/`Sec-Fetch-Site` CSRF checks, password resets revoke all active user sessions transactionally, and rate limits protect `/login`, `/register`, `/forgot-password`, and `/reset-password`.

### 12. Why separate zero-key database benchmarks from fault-injection tests (mocked providers) and live LLM metrics?
When building a portfolio app whose AI keys are optional, reporting simulated numbers as live LLM performance would be dishonest. Measuring three layers separately gives reproducible evidence:
- **Zero-key PostgreSQL benchmark (`2026-12-03`, `N = 5` trips)**: **37ms** avg end-to-end generation + DB transaction latency (`21–80ms`), `100%` budget adherence.
- **Fault-injection test (mocked providers, `2026-12-03`, `N = 10`)**: Injects malformed schemas, over-budget outputs, and simulated HTTP `429` into mocked `fetch` -> **60%** first pass -> **90%** recovered via Zod retry + Critic re-plan (`12ms` orchestration overhead).
- **Post-fix live benchmark (`npm run metrics:live` -> `docs/metrics-live.json`, `2026-12-03`, `N = 20` trips)**: With local `GEMINI_API_KEY` (`gemini-3.5-flash-lite` -> `gemini-3.1-flash-lite` / `gemini-flash-lite-latest`), **90%** (`18/20`) passed first try and **95%** (`19/20`) succeeded after retry at **12,103ms** avg / **21,355ms** p95 with **5%** (`1/20`) clean fallback to `TravelMate-RuleEngine-v2` — compared against the historical pre-fix `2026-12-02` run (`docs/metrics-live-pre-fix-2026-12-02.json`: `0%` -> `35%`, `65%` fallback).

### 13. How did you measure AI quality, and what are the limits of that measurement?
We measure AI output reliability at two distinct levels using [`scripts/measure-metrics.ts`](../scripts/measure-metrics.ts) and [`scripts/measure-live-ai.ts`](../scripts/measure-live-ai.ts):
1. **Structural & constraint validity (`fault-injection test (mocked providers)` + live runs)**: Does the output satisfy our Zod v4 schema on the first pass (`firstPassValidityRate`), recover within 1 Zod schema retry + 1 Critic Re-Plan pass (`validityAfterRetryReplan`), stay within the user's 7-category total budget cap, include zero duplicate attractions across days, avoid overlapping timestamps, respect `<= 6` stops / `<= 660` active minutes per day, honor avoided preference terms, and degrade cleanly to the built-in planner without crashing?
2. **Operational reliability**: End-to-end average and `p95` request latency, provider distribution (`gemini`: `95%`, `rule-based`: `5%` on `2026-12-03`), fallback rate (`5%`), and exact failure reason codes persisted via `TripGenerationMetadata`.
3. **Limits of this measurement**:
   - **No automated human preference / LLM-as-a-judge rubric**: Passing Zod + the deterministic Critic proves schema validity, budget adherence, non-overlapping times, and non-duplication — not subjective itinerary taste or travel-pacing enjoyment.
   - **Fault-injection tests use mocked providers**: Our fault-injection test (mocked providers) swaps `globalThis.fetch` with deterministic HTTP fixtures to verify control-flow recovery; it measures retry/re-plan logic, never real model reasoning quality.
   - **Live benchmark variance**: A 20-trip live run reflects performance for those specific prompts, destinations, and free-tier RPM/RPD quotas (`Gemini`, `Groq`), which fluctuate as providers throttle or retire models.
   - **Catalog & heuristic pricing bounds**: Cost numbers inside both AI and built-in plans remain planning estimates rather than live hotel, ticket, or transit quotes.

### 14. What happened when the AI models were retired, and how did you fix it?
In production, both primary free-tier providers failed simultaneously, causing silent degradation to `"Grounded Deterministic Fallback"`:
- **Root causes identified**: (1) `gemini-2.5-flash` returned `HTTP 404` (retired) and `gemini-3.8-flash` hit `HTTP 429` (quota exhausted); (2) Groq's default `llama-3.3-70b-versatile` was shut down in August 2026 with no Groq fallback model list configured; (3) `AI_TIMEOUT_MS` at `12000ms` aborted complex multi-day JSON generation while strict regex Zod `responseJsonSchema` caused Gemini `HTTP 400` state errors; and (4) `reserveGlobalAiQuota`, `streamTextWithFailover`, and `advisor.ts` swallowed DB/HTTP errors without propagating reason codes.
- **Fixes implemented**: Verified live models via `GET /v1beta/models` + test prompts (`scripts/check-ai-providers.ts`), updated defaults to `gemini-3.5-flash-lite` (fallback `gemini-3.1-flash-lite`, `gemini-flash-lite-latest`) and Groq `openai/gpt-oss-120b` (`openai/gpt-oss-20b`, `qwen/qwen3.8-27b`), added structural Gemini schema simplification, per-model/provider health cooldowns, `20s`/`28s` timeout budget + `maxDuration = 45`, conditional Stage 3 optimizer skipping, 12 standardized failure reason codes, and authenticated `GET /api/health/ai`. Live 20-trip Gemini completion rose from `35%` (historical `2026-12-02`) to **`95%`** (`90%` first-pass on `2026-12-03`).
