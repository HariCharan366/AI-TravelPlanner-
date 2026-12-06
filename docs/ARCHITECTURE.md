# TravelMate AI Architecture

## High-Level System Overview

TravelMate AI follows a **hybrid AI + deterministic architecture** built on Next.js 16 App Router, React 19, TypeScript (strict), Tailwind CSS v4, and Prisma 7 with PostgreSQL.

1. **Request Security & Routing (`src/proxy.ts` + `next.config.ts`)**
   - Uses Next.js 16 `src/proxy.ts` (`proxy` handler) to enforce CSRF protection (`Origin` / `Sec-Fetch-Site`) on mutating API requests and optimistic cookie checks on protected dashboard/trip routes.
   - Authoritative session validation (`requireApiUser` / `requirePageUser`) and ownership verification (`assertTripOwnership`) run inside every protected server route using SHA-256 hashed session tokens stored in PostgreSQL (`Session`).
   - Strict CSP headers allow `'self'` scripts/connections and permit `https://tile.openstreetmap.org` / `https://*.tile.openstreetmap.org` strictly for Leaflet map tiles. All LLM, Nominatim, Open-Meteo, and Frankfurter requests happen server-side so secrets stay strictly in server memory and upstream rate limits / caches are shared cleanly across users.

2. **Multi-Provider Free AI Pipeline (`src/lib/ai/`)**
   - **`providers/adapters.ts`**: Iterates configured free-tier providers (`gemini` [`gemini-3.5-flash-lite` -> `gemini-3.1-flash-lite` -> `gemini-flash-lite-latest` on `404`/`429`] -> `groq` [`openai/gpt-oss-120b` -> `openai/gpt-oss-20b` -> `qwen/qwen3.8-27b`] -> `openrouter` with `:free` suffix enforcement -> `cloudflare`) using `AbortSignal.timeout` bounded by an overall failover budget (`AI_OVERALL_BUDGET_MS`), provider health cooldowns, structural `responseJsonSchema` simplification for Gemini, and automatic failover on HTTP `401`/`403`/`404`/`429`, `5xx`, truncation, or timeout.
   - **`schemas.ts`**: Enforces strict Zod v4 structured output contracts. Invalid JSON triggers one targeted retry appending the exact Zod issue paths before failing over.
   - **`pipeline.ts` & `critic.ts`**:
     1. SHA-256 cache lookup in PostgreSQL (`AiResponseCache`, 24h TTL).
     2. Per-user sliding-window rate limit (`ai-gen:userId`) + shared PostgreSQL daily counter (`AiUsageDailyCounter`).
     3. Stage 1 Researcher -> Stage 2 Builder (guided by resolved `diningTier`, per-meal budget range, vegetarian preferences, and grounded city dining options) -> Stage 3 Budget Optimizer -> Stage 4 Deterministic Critic (checks exact day count, budget ceiling, 7-category completeness, duplicate sights, same-day lunch/dinner differentiation, zero cross-day repeated restaurants, dining tier alignment, time overlaps, <= 6 stops/660min daily load, transit windows, avoided terms) + 1 targeted Re-Plan pass.
     4. Telemetry stored per generation inside `TripGenerationMetadata` (`providerUsed`, `retriesCount`, `criticPassed`, `fallbackUsed`, `cacheHit`, `criticIssues`).
   - **`safety.ts`**: Strips emails/API keys before outbound prompts, neutralizes injection tokens (`ignore previous instructions`, role markers), and wraps user-entered destination/preference fields in `<UNTRUSTED_USER_DATA>`.

3. **Grounded Streaming Trip Advisor (`src/lib/ai/advisor.ts` & `/api/trips/[tripId]/assistant`)**
   - Reads only the owner's saved trip snapshot (`loadGroundedTripSnapshot`), emits real-time Server-Sent Events (`text/event-stream`) when requested, or falls back to deterministic grounded analysis.
   - For modification intents (`"Make Day 2 cheaper"`, `"Swap an activity"`, `"Add a relaxed evening"`), emits an explicit `proposal` payload (`AiAdvisorProposalPayload`) validated strictly against saved `dayId` / `activityId` records.
   - Changes persist in PostgreSQL only after the user clicks **Apply Changes**, which hits `POST /api/trips/[tripId]/assistant/apply` (`applyAdvisorProposalToTrip`) inside a Prisma `$transaction`.

4. **Live Free Data & PostgreSQL TTL Caching (`src/lib/live/`)**
   - **`cache.ts`**: Shared Postgres `ExternalApiCache` table + `scheduleNominatimRequest` serializing OpenStreetMap Nominatim calls to `>= 1,100ms` spacing cleanly + bounded `AbortSignal.timeout` + single transient retry.
   - **`weather.ts`**: Integrates Open-Meteo `forecast` (<= 15 days out, 6h TTL) and `archive` (> 15 days seasonal same-date reference, 7d TTL), decoding WMO weather codes into indoor/outdoor planning hints.
   - **`currency.ts`**: Fetches keyless ECB daily rates via Frankfurter.dev (24h TTL) with deterministic offline reference table fallback (`fallbackUsed: true`).

5. **Offline Intercity Transit & Airport Lookup (`src/lib/planner/airports.ts`, `transit-and-costs.ts`, `/api/transit/estimate`)**
   - **`airports.ts`**: Queries the bundled `3,245`-airport public-domain OurAirports catalog (`src/lib/planner/data/airports.json`, `< 500 KB`) completely offline, resolving commercial origin/destination pairs inside `MAX_AIRPORT_CATCHMENT_KM` (`150 km`) and rejecting same-airport or >`150 km` catchments with explicit reasons.
   - **`resolveIntercityMode` & Mode-Driven Windows**: Evaluates `AUTO`, `TRAIN`, `BUS`, or `FLIGHT`. `AUTO` preserves standard overland fit while recommending `FLIGHT` on `>= 700 km` corridors without forcing it; explicit `FLIGHT` uses door-to-door minutes (cab transfer + check-in + jet flight + baggage exit + cab transfer), distance-band INR airfares scaled by `travelStyle`, mode-aware Day-1 arrival / Day-N departure windows, over-budget flight warnings, and keyless Google Flights search links.

6. **Shared Budget-by-Style Estimator & Trip Consistency (`src/lib/budget/baseline.ts`, `style-estimates.ts`, `/api/budget/estimate`)**
   - **`baseline.ts` (`estimateDestinationTotalInr`)**: Single shared pure helper computing 7-category baseline costs in INR (`rooms = Math.ceil(travellers / 2)`, `nights = days <= 1 ? 0 : days - 1`, `dailyCostsInr` for curated cities or `DEFAULT_COST_BASELINE_INR` fallback for custom cities). Imported directly by `generator.ts`, `recommendations.ts`, and `style-estimates.ts` so no baseline numbers are duplicated.
   - **`style-estimates.ts` (`estimateBudgetByStyle`, `getBudgetFitStatus`, `suggestBudgetFixes`)**: Computes `-12%` (`lowTotal`) to `+15%` (`highTotal`) ranges across `BUDGET`, `MODERATE`, and `LUXURY` without AI calls, adding an explicit round-trip intercity transport line when origin is provided (`FLIGHT` via `calculateExpectedTravelPlan` when selected), tagging `confidence: "CURATED" | "GENERAL"`, and generating ranked non-intrusive fix suggestions (`SET_STYLE`, `SET_TRANSPORT`, `SET_DAYS`, cheaper destinations, `SET_BUDGET`) only when `enteredBudget < selectedStyle.lowTotal`.
   - **Generator-to-Estimator Tolerance**: When a trip is generated without tight-budget overrides, its saved 7-category total stays within approximately `-15%` to `highTotal` (`+15%`) of `estimateBudgetByStyle(...).estimatedTotal`. Small gaps occur intentionally because `generator.ts` refines `LOCAL_TRANSPORT` using city-specific transit hub rates (`CITY_TRANSIT_PROFILES` + inter-stop hop calculations) and refines `ATTRACTIONS` using actual scheduled monument gate fees capped at baseline, whereas the pre-creation estimator runs instantaneously from destination baselines.

7. **Product Export, Share & Visual Analytics**
   - **Maps**: Imperative `LeafletRouteMap` dynamically loaded with `ssr: false`, displaying numbered stop pins & sequential routes alongside external Google Maps links.
   - **Analytics**: Recharts `BudgetCharts` (category donut + daily stacked breakdown) synchronized live with `BudgetManager`.
   - **Sharing, Disclaimers & Exports**: Revocable cryptographic `shareToken` (`POST/DELETE /api/trips/[tripId]/share`) backing `/share/[token]` (notes & account info excluded), reusable `<VenueDisclaimer />` notices across itinerary/places/guide/landing/share views reminding travellers to verify hours/prices on Google Maps, plus RFC 5545 `.ics` export (`src/lib/export/ics.ts`) and client-side `jsPDF` generation (`src/lib/export/pdf.ts`).
