# TravelMate AI — Interview & Defense Notes

## 12 Likely Engineering & AI System Design Questions

### 1. Why did you build a 4-provider failover chain instead of calling a single AI SDK?
Free AI API tiers enforce strict rate and daily quotas (e.g., Gemini `5–15 RPM`, OpenRouter `:free` `50 RPD`, Groq `1,000 RPD`) and occasionally return HTTP `429` or `503`. Abstracting providers behind `generateJsonWithFailover` / `streamTextWithFailover` (`src/lib/ai/providers/adapters.ts`) with per-provider `AbortSignal.timeout` decouples product reliability from any single vendor, while keeping our deterministic rule-based planner as the final `100%` uptime safety net when zero keys are configured or all quotas are exhausted.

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

### 12. Why separate zero-key database benchmarks from controlled fault-injected AI evaluations?
When deploying a portfolio app with optional API keys, reporting opaque "100% accuracy" numbers without live credentials would be dishonest. Measuring (a) actual local Postgres end-to-end trip generation latency (`78ms` avg across 5 curated destinations with `100%` fallback uptime) separately from (b) our deterministic fault-injected evaluation (`60% -> 90%` valid recovery via Zod retry + Critic loop, `55/55` tests, `70.06%` line coverage) gives interviewers verifiable, reproducible evidence.
