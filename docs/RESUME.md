# TravelMate AI — Resume & Portfolio Assets

## 2-Line Project Description
**TravelMate AI** is an AI-powered full-stack travel planner built on Next.js 16, React 19, TypeScript, Prisma 7, and PostgreSQL using 100% permanent free-tier APIs. It combines a multi-provider LLM pipeline (with Zod schema validation, critic budget re-planning, and rule-based fallback), SSE streaming itinerary diffs, live weather, currency conversion, and Leaflet maps.

---

## Resume Bullet Points (Concise, 1 Claim per Bullet, Grounded in Measured Facts)

- **Multi-Provider AI Pipeline**: Built a free multi-provider LLM pipeline (Gemini -> Groq -> OpenRouter -> Cloudflare) with Zod-validated outputs, budget critic re-plan, and rule-based fallback; verified by fault-injection tests (mocked providers: **60% -> 90%** recovery).
- **Measured Live LLM Quality**: Achieved **90%** first-pass and **95%** post-retry AI itinerary validity (`12,103ms` avg latency, **5%** fallback rate) across **20** live varied trips run on **2026-12-03** (`gemini-3.5-flash-lite` / `3.1-flash-lite`).
- **Grounded Streaming Advisor**: Engineered an SSE Trip Advisor generating transactional preview diffs, protected by `<UNTRUSTED_USER_DATA>` prompt-injection fencing, a 24h Postgres request cache, and daily global quota counters.
- **Resilient Live Travel Adapters**: Integrated keyless Open-Meteo weather forecasts/archives, Frankfurter ECB FX conversion, and Leaflet/OSM route maps behind a serialized `1.1s` Nominatim queue and graceful offline degradation.
- **Testing & Delivery Engineering**: Maintained GitHub Actions Postgres CI, multi-stage Docker builds, Vercel deployment, and **69/69** passing automated tests (**66** Vitest tests at **77.85%** line coverage + **3** Playwright E2E journeys).
- **Production Incident Resolution**: Diagnosed silent fallback in production caused by retired Gemini 2.5 (`404`) and Groq models plus a 12s timeout and swallowed errors; fixed with model failover chains, 12 reason codes, and an authenticated `/api/health/ai` probe.

---

## LinkedIn Project Post Draft

Excited to share **TravelMate AI** — a full-stack AI travel planner engineered on **100% permanent free-tier infrastructure ($0/month)** using Next.js 16, React 19, TypeScript, Prisma 7, and PostgreSQL.

Here is how I made free-tier generative AI reliable in production:
1. **Multi-Provider Failover & Critic Loop**: Routes across Gemini (`gemini-3.5-flash-lite` -> `gemini-3.1-flash-lite`), Groq (`openai/gpt-oss-120b`), OpenRouter `:free`, and Cloudflare Workers AI with Zod validation retries, budget critic re-planning, and instant built-in fallback (**60% -> 90%** recovery in mocked fault-injection tests; **90% -> 95%** completion across **20** live trips at `12,103ms` avg latency and **5%** fallback on **2026-12-03**).
2. **Production Model-Retirement Incident Fix**: Diagnosed silent production fallback triggered by retired Gemini 2.5 / Groq defaults, strict `responseJsonSchema` constraints, and 12s timeouts (which held an earlier pre-fix run to `35%` recovery) — resolved with verified Flash-Lite & `gpt-oss` fallback chains, structural schema adaptation, 12 reason codes, and `/api/health/ai`.
3. **Grounded Streaming Diffs**: The SSE Trip Advisor previews edits (`"Make Day 2 cheaper"`) inside an inspectable diff card before writing transactionally to PostgreSQL, protected by prompt-injection fencing, 24h SHA-256 request caching, and daily quota ledgers.
4. **Live Free Data & Export**: Open-Meteo weather forecasts/seasonal archives, Frankfurter ECB FX rates, Leaflet + OpenStreetMap day maps, Recharts analytics, dark mode, `.ics` & PDF exports, and revocable `/share/[token]` links.
5. **Verified Engineering**: **69/69 automated tests passing** (**66** Vitest with **77.85%** line coverage + **3** Playwright Chromium E2E) backed by GitHub Actions Postgres CI & Docker.

Live Demo: https://travelplanner-ai-seven.vercel.app
Repo: https://github.com/HariCharan366/AI-TravelPlanner-

#NextJS #TypeScript #PostgreSQL #Prisma #GenerativeAI #FullStackEngineering #SoftwareEngineering
