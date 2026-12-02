# TravelMate AI — Free AI Trip Planner & Live Route Maps

[![CI](https://github.com/HariCharan366/AI-TravelPlanner-/actions/workflows/ci.yml/badge.svg)](https://github.com/HariCharan366/AI-TravelPlanner-/actions/workflows/ci.yml)
[![Live Demo](https://img.shields.io/badge/Live_Demo-Vercel_Hobby-0f766e)](https://travelplanner-ai-seven.vercel.app)
![Next.js 16](https://img.shields.io/badge/Next.js-16.4-black)
![React 19](https://img.shields.io/badge/React-19.3-149eca)
![TypeScript Strict](https://img.shields.io/badge/TypeScript-Strict-3178c6)
![Prisma 7 + PostgreSQL](https://img.shields.io/badge/Prisma_7-PostgreSQL-2d3748)

**Live App:** https://travelplanner-ai-seven.vercel.app

An AI-powered, budget-aware, end-to-end travel planning platform built on **100% permanent free-tier infrastructure** (zero credit cards, zero paid subscriptions). Connects a multi-provider free LLM orchestration pipeline (with strict Zod v4 validation, Critic re-plan loop, and instant deterministic rule-based fallback) with live Open-Meteo weather forecasts, Frankfurter ECB currency conversion, embedded OpenStreetMap Leaflet route maps, interactive Recharts budget analytics, revocable public share links, PDF & `.ics` calendar exports.

---

## Visual Preview

![Itinerary, Open-Meteo Weather & Embedded Leaflet Route Map](docs/screenshots/workspace-map-weather.png)

### Interactive Recharts Budget Analytics & Dark Mode

![Dark Mode Recharts Budget Donut & Stacked Bar Analytics](docs/screenshots/dark-budget-charts.png)

### Grounded Streaming Trip Advisor & Unapplied Diff Preview

![Streaming Grounded AI Advisor & Safe Diff Preview](docs/screenshots/advisor-diff.png)

---

## Core Features

- **Multi-Step Free AI Trip Generation Pipeline** (`src/lib/ai/`):
  - **4-stage agent flow**: Destination Researcher -> Itinerary Builder -> Budget Optimizer -> Deterministic Critic & single targeted Re-Plan pass.
  - **Automatic multi-provider failover**: Gemini AI Studio Free (`gemini-3.5-flash-lite` with `gemini-3.1-flash-lite,gemini-flash-lite-latest` fallback on `404`/`429`) -> Groq Free (`openai/gpt-oss-120b` with `openai/gpt-oss-20b,qwen/qwen3.8-27b` fallback) -> OpenRouter (`:free` models enforced) -> Cloudflare Workers AI -> deterministic Rule-Based Engine (`TravelMate-RuleEngine-v2`).
  - **Strict schema & safety**: Zod v4 structured output enforcement with single validation-feedback retry, PII/API-key redaction, `<UNTRUSTED_USER_DATA>` prompt-injection fencing, PostgreSQL SHA-256 request caching, and per-user + global daily quota guardrails.
- **Grounded SSE Streaming Trip Advisor**:
  - Grounded strictly in the owner's saved itinerary & 7-category budget snapshot.
  - Streams responses via Server-Sent Events (`text/event-stream`) and generates interactive **unapplied preview diffs** for `"Make Day 2 cheaper"`, `"Swap an activity"`, and `"Add a relaxed evening"` before writing inside a Prisma transaction (`POST /api/trips/[tripId]/assistant/apply`).
- **Live Free Travel Intelligence (Cached & Offline-Safe)**:
  - **Weather Forecast & Pacing** (`Open-Meteo`): Live 16-day forecast + seamless seasonal archive fallback for far-future trips, decoding WMO codes into indoor/outdoor pacing recommendations (CC-BY 4.0).
  - **Multi-Currency Budget Converter** (`Frankfurter.dev`): 24h-cached European Central Bank reference rates inside the 7-category budget manager.
  - **Interactive Day-Wise Map** (`Leaflet` + `OpenStreetMap`): Numbered itinerary pins, sequential route polylines, popups, and external Google Maps search/directions links.
- **Product Polish & Portability**:
  - Recharts Category Donut & Daily Stacked Bar charts with live overrun alerts.
  - Revocable public read-only share links (`/share/[token]`), client-side PDF export (`jsPDF`), RFC 5545 `.ics` calendar download, dark/light theme persistence, route loading skeletons, and error boundaries.
  - Argon2id authentication, HTTP-only HMAC-signed session cookies, timing-safe password reset tokens, and CSRF protection via Next.js 16 `src/proxy.ts`.

---

## Free Stack (Zero Credit Cards Required)

Every external integration below has an un-carded permanent free tier (or is keyless) and degrades cleanly into PostgreSQL caches or built-in fallbacks:

| Capability | Service / Library | Verified Free Tier Limits | Graceful Degradation / Fallback |
| --- | --- | --- | --- |
| **LLM Primary** | Google AI Studio (Gemini Free) | `5–15 RPM`, `500–1,500 RPD` (`gemini-3.5-flash-lite` -> `gemini-3.1-flash-lite` / `gemini-flash-lite-latest` on `404`/`429`) | Automatic model fallback + provider health cooldown then failover to Groq |
| **LLM Failover 1** | Groq Free Tier | `~30 RPM`, `1,000 RPD`, `8K TPM`, `200K TPD` (`openai/gpt-oss-120b` -> `openai/gpt-oss-20b` / `qwen/qwen3.8-27b`) | Model fallback + failover to OpenRouter `:free` |
| **LLM Failover 2** | OpenRouter `:free` | `20 RPM`, `50 RPD` (daily UTC reset, `:free` enforced) | Failover to Cloudflare Workers AI |
| **LLM Failover 3** | Cloudflare Workers AI | `10,000 Neurons/day` | Built-in `TravelMate-RuleEngine-v2` (works with **0 API keys**) |
| **Weather** | Open-Meteo Forecast & Archive | `600 req/min`, `10,000 req/day`, keyless (CC-BY 4.0) | 6h/7d Postgres TTL cache -> calm offline message |
| **FX Rates** | Frankfurter API (`api.frankfurter.dev`) | Keyless, ECB daily rates, fair-use soft limit | 24h Postgres cache -> built-in INR static baseline map |
| **Maps & Geocoding** | Leaflet + OpenStreetMap + Nominatim | Keyless; Nominatim max `1 req/sec` global policy | In-process `1.1s` serialized queue + 7–30d Postgres cache + Google Maps URLs |
| **Charts** | Recharts (MIT) | Open-source local bundle | Client-side hydration skeleton fallback |
| **Database** | PostgreSQL (`Neon` free / local Docker) | Neon `1 GB` storage, `100 CU-hrs/mo`, auto-wake | Health check cleanly handles cold starts (`SELECT 1`) |
| **Hosting & CI** | Vercel Hobby + GitHub Actions | `100 GB/mo` non-commercial; unlimited CI on public repos | Self-hostable anytime via included `Dockerfile` & `docker-compose.yml` |
| **Email** | Console / Dev Outbox (Resend optional) | `$0` local console; Resend optional `100/day`, `3,000/mo` | Defaults to `EMAIL_PROVIDER="console"` safely |

---

## System Architecture

```mermaid
flowchart TD
  Client["Browser UI (Next.js App Router + React 19 + Dark Mode + Leaflet + Recharts)"]
  Proxy["Next.js 16 Edge Proxy (CSRF Origin Check + Optimistic Session Gate)"]
  API["Next.js Route Handlers (Auth, Zod v4 Validation, Rate Limiter, Ownership Checks)"]
  AI["Multi-Step AI Orchestrator (Gemini -> Groq -> OpenRouter :free -> Cloudflare -> Rule Engine)"]
  Live["Live Data Adapters (Open-Meteo Weather, Frankfurter FX, Nominatim 1req/s Queue)"]
  DB["PostgreSQL + Prisma 7 (Users, Trips, Telemetry, Daily AI Quota, Response/API TTL Caches)"]

  Client -->|"HTTPS / SSE Stream"| Proxy
  Proxy --> API
  API -->|"Cache Check + Generation"| AI
  API -->|"6h-30d TTL Cache"| Live
  AI --> DB
  Live --> DB
  API --> DB
```

---

## Agent Pipeline & Critic Validation Loop

```mermaid
flowchart LR
  Req["Trip Request + Safe User Context"] --> Cache{"SHA-256 Postgres Cache Hit?"}
  Cache -->|"Yes (0ms Quota)"| Save["Map Curated/OSM Coords & Save to Postgres"]
  Cache -->|"No"| Guards{"Keys Present & Quotas OK?"}
  Guards -->|"No"| Fallback["Rule-Based Budget Engine v2"]
  Guards -->|"Yes"| S1["Stage 1: Destination Researcher (JSON)"]
  S1 --> S2["Stage 2: Itinerary Builder (Zod Retry x1)"]
  S2 --> S3["Stage 3: 7-Category Budget Optimizer"]
  S3 --> S4{"Stage 4: Deterministic Critic"}
  S4 -->|"Pass (Cap, No Dupes/Overlaps)"| WriteCache["Store 24h Cache -> Save Telemetry"]
  S4 -->|"Fail"| Replan["Targeted Re-Plan With Critic Issues (x1)"]
  Replan --> S5{"Critic Re-Check"}
  S5 -->|"Pass"| WriteCache
  S5 -->|"Fail / Exhausted"| Fallback
```

---

## Quickstart

### 1. Local Development (Zero API Keys Required)

```bash
git clone https://github.com/HariCharan366/AI-TravelPlanner-.git
cd AI-TravelPlanner-
npm install
cp .env.example .env
# Start local Postgres (`prisma dev` or local Postgres) and apply migrations:
npx prisma migrate deploy
npx tsx prisma/seed.ts
npm run dev
```

Open `http://localhost:3000`. In development (`NODE_ENV !== "production"`), or when explicitly enabled with `SEED_DEMO=true`, `prisma/seed.ts` seeds a sample account and three starter trips:
- **Email**: `demo.planner@travelmate.local`
- **Password**: `DemoPlanner!2026`
- Also includes a local public shared demo itinerary at `/share/demo-guntur-share-preview`.
- In production (`NODE_ENV=production`), `prisma/seed.ts` skips seeding `demo.planner@travelmate.local` unless `SEED_DEMO=true` is explicitly set.

### 2. Local Container Stack (Docker Compose)

```bash
docker compose up --build
# Apply schema inside running container once DB is healthy:
docker compose exec app npx prisma migrate deploy
```

---

## Environment Variables

See `.env.example` for copy-ready defaults:

| Variable | Required | Default / Purpose |
| --- | --- | --- |
| `DATABASE_URL` | Yes | PostgreSQL connection string (Neon free tier or local Postgres) |
| `SESSION_SECRET` | Prod Yes | >= 32-byte entropy for HMAC-SHA256 session tokens |
| `APP_URL` | Yes | Canonical app URL (`http://localhost:3000` or Vercel URL) |
| `GEMINI_API_KEY` | Optional | Google AI Studio free API key (`GEMINI_MODEL=gemini-3.5-flash-lite`, `GEMINI_FALLBACK_MODELS=gemini-3.1-flash-lite,gemini-flash-lite-latest`) |
| `GROQ_API_KEY` | Optional | Groq free tier key (`GROQ_MODEL=openai/gpt-oss-120b`, `GROQ_FALLBACK_MODELS=openai/gpt-oss-20b,qwen/qwen3.8-27b`) |
| `OPENROUTER_API_KEY` | Optional | OpenRouter key (`OPENROUTER_MODEL` enforces `:free` suffix) |
| `CLOUDFLARE_ACCOUNT_ID` / `CLOUDFLARE_API_TOKEN` | Optional | Cloudflare Workers AI free 10k neurons/day allocation |
| `AI_DAILY_GLOBAL_LIMIT` | Optional | Shared daily Postgres request cap (`120`) |
| `AI_TIMEOUT_MS` | Optional | Per-provider request timeout in ms (`20000`, capped at `30000`) |
| `AI_OVERALL_BUDGET_MS` | Optional | Total failover/pipeline budget in ms (`28000`, capped at `40000`) |
| `AI_HEALTH_SECRET` | Optional | Secret header (`x-ai-health-secret`) for non-session `GET /api/health/ai` checks |
| `EMAIL_PROVIDER` / `RESEND_API_KEY` | Optional | `"console"` by default; `"resend"` optional free tier |
| `SEED_DEMO` | Optional | `"false"` in production; set `"true"` to explicitly allow seeding `demo.planner@travelmate.local` |

---

## API Reference (App Router)

| Method & Path | Auth / Gate | Purpose |
| --- | --- | --- |
| `GET /api/health` | Public | DB readiness + configured AI provider count |
| `GET /api/health/ai` | Session or `x-ai-health-secret` | Rate-limited live AI quota ledger & provider model probe |
| `POST /api/auth/{register,login,logout,forgot-password,reset-password}` | Public / Token | Argon2id account management & session cookies |
| `GET / POST /api/trips` | Session + Owner | List trips; generate AI/fallback itinerary + telemetry |
| `GET / PATCH / DELETE /api/trips/[tripId]` | Session + Owner | Read, update metadata, or delete a saved trip |
| `POST / DELETE /api/trips/[tripId]/share` | Session + Owner | Create or revoke `/share/[token]` public link |
| `POST /api/trips/[tripId]/assistant` | Session + Owner | Grounded Advisor Q&A + SSE streaming diff proposals |
| `POST /api/trips/[tripId]/assistant/apply` | Session + Owner | Transactional confirmation of advisor diff ops |
| `PATCH /api/trips/[tripId]/expenses` | Session + Owner | Update 7-category overrides & recalculate caps |
| `GET /api/live/weather?tripId=...` | Session + Owner | Cached Open-Meteo daily forecast / historical fallback |
| `GET /api/live/currency?base=INR` | Session | 24h cached Frankfurter ECB exchange rates |

---

## Measured Verification & Benchmark Results

All metrics below come directly from running the repo's real test suites and benchmark scripts (`scripts/measure-metrics.ts`) against local PostgreSQL:

- **Automated Test Suite**: **69 / 69 tests passing**
  - **66 Vitest tests across 14 suites**: AI validation/failover/reason codes/cache/rate-limiting (`10`), AI `/api/health/ai` & Postgres quota ledger (`3`), live Weather/Currency/Nominatim adapters (`5`), UI components (`12`), calendar `.ics`/PDF/dark mode (`5`), budget math (`7`), planner logic (`6`), validation & authz (`4`), Postgres integration flows (`14`).
  - **3 Playwright Chromium E2E journeys**: Full registration -> destination recommender -> trip generation -> AI engine transparency badge -> weather/Leaflet map -> Recharts dark mode -> currency switcher -> `.ics` & PDF export -> public `/share/[token]` -> SSE mocked-Gemini streaming diff apply -> ownership checks -> cleanup.
- **Vitest V8 Code Coverage** (covered workspace files in `src/`):
  - **Lines**: **77.76%**
  - **Statements**: **75.43%**
  - **Functions**: **74.62%**
- **Measured Latency & Fault-Injection (`npx tsx scripts/measure-metrics.ts`)**:
  - **Zero-Key End-to-End PostgreSQL Benchmark (`N = 5` trips)**: **125ms** average generation + transaction write latency (`61–290ms`), **100%** built-in fallback availability, **100%** budget-cap adherence.
  - **Fault-Injection Test (`N = 10`, Mocked HTTP Provider — NOT Live LLM Performance)**: Runs `runMultiStepAiTripPipeline` against mocked `fetch` responses injecting 6 valid outputs, 2 Zod schema faults, 1 over-budget Critic rejection, and 1 HTTP `429` exhaustion -> **60%** valid first pass, **90%** valid after Zod retry + Critic Re-Plan loop, **10%** safe fallback on simulated `429`, **30ms** average orchestration overhead.
- **Live Free-Tier AI Benchmark (`npm run metrics:live` -> [`docs/metrics-live.json`](docs/metrics-live.json))**:
  - **Run Date**: `2026-12-02` (`2026-12-02T20:34:32.083Z`, `N = 20` varied destinations/budgets/durations/interests run sequentially with only `GEMINI_API_KEY` set locally — `gemini-3.8-flash` primary with `gemini-3.5-flash-lite` `404`/`429` fallback, and no Groq/OpenRouter/Cloudflare failover keys configured).
  - **First-Pass Validity**: **0%** (`0 / 20`) | **Validity After Retry / Re-Plan**: **35%** (`7 / 20` completed via live `gemini-3.5-flash-lite` after 1 retry)
  - **Latency**: **10,766ms** average (`1,258–14,702ms`), **14,501ms** p95
  - **Provider Distribution & Resilience**: `gemini`: **7** (`35%`), `rule-based`: **13** (`65%`); **65%** fallback rate (`13` degraded cleanly to `TravelMate-RuleEngine-v2` with zero crashes: `3` HTTP `429`, `3` HTTP `503`, `7` `ALL_FREE_AI_PROVIDERS_FAILED` Builder timeout/schema exhaustion).

---

## Known Limitations

1. **Small Free LLM Quotas**: Free tiers on Google AI Studio, Groq, OpenRouter (`:free`), and Cloudflare Workers AI enforce strict RPM/RPD caps (paired with TravelMate AI's shared Postgres `AI_DAILY_GLOBAL_LIMIT`); heavy concurrent usage automatically fails over across providers or falls back to the built-in deterministic planner.
2. **Limited Curated Destination Catalog**: Rich pre-verified attraction, neighborhood lodge zone, and local fare guides cover a finite curated catalog; destinations outside that list rely on live OpenStreetMap Nominatim/Overpass queries and AI synthesis.
3. **Nominatim 1 req/sec Usage Policy**: Outbound OpenStreetMap Nominatim lookups are strictly serialized through an in-process `1.1s` queue with PostgreSQL TTL caching, which adds ~1 second latency for uncached global destinations under concurrent requests.
4. **Free Database Cold Starts**: Serverless PostgreSQL free tiers (such as Neon Free) automatically suspend idle compute after inactivity, causing brief wake latency on the first cold request.
5. **Estimated (Not Live) Pricing**: All 7-category expense totals, daily breakdowns, hotel bands, and activity entry allowances are planning estimates—not live airline, rail, hotel, or ticket inventory quotes. Verify live prices and opening hours before booking.

---

## Challenges & Engineering Decisions

1. **Leaflet + Next.js CSP + React 19 StrictMode**: Replaced `react-leaflet` (Hippocratic-2.1 license & React 19 double-mount issues) with an imperative TypeScript `LeafletRouteMap` client component dynamically imported with `ssr: false` and explicit `map.remove()` cleanup, alongside updating `next.config.ts` `img-src` CSP for OpenStreetMap tile hosts.
2. **Preventing Free-Quota Exhaustion**: Combined per-user in-memory sliding-window rate limits, a PostgreSQL shared daily request budget (`AiUsageDailyCounter`), and SHA-256 deterministic response caching (`AiResponseCache`), while ensuring every AI request strips PII/keys and isolates user preferences inside `<UNTRUSTED_USER_DATA>` blocks.
3. **16-Day Weather Horizon Handling**: Trips scheduled beyond Open-Meteo's 16-day forecast horizon seamlessly switch to Open-Meteo's historical Archive API for the identical calendar dates from prior years, transparently badged as `Seasonal Archive Reference`.

---

## Future Scope

- Optional Redis rate limiter alongside current PostgreSQL + sliding-window fallback for multi-region Edge scaling.
- Multi-traveller collaborative voting & live share comments.
- User-triggered real-time re-ranking when connected to live Google AI Studio / Groq keys in deployment.
