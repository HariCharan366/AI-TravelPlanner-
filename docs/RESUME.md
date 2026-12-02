# TravelMate AI — Resume & Portfolio Assets

## 2-Line Project Description
**TravelMate AI** is an AI-powered full-stack travel planner built on Next.js 16, React 19, TypeScript, Prisma 7, and PostgreSQL using 100% permanent free-tier APIs. It combines a 4-stage multi-provider LLM pipeline (with Zod schema retries, deterministic critic re-planning, and rule-based fallback) with SSE-streamed itinerary diffs, live Open-Meteo weather, Frankfurter currency conversion, Leaflet OSM maps, and Recharts analytics.

---

## Resume Bullet Points (Grounded Strictly in Measured Facts)

- **Architected a zero-cost multi-provider AI trip generation pipeline** across Gemini (`gemini-3.8-flash` -> `gemini-3.5-flash-lite` on `404`/`429`), Groq, OpenRouter (`:free`), and Cloudflare Workers AI with automatic failover, Zod v4 structured-output retries, a 4-stage Researcher -> Builder -> Optimizer -> Critic loop, and deterministic fallback — verified with **fault-injection tests** using mocked HTTP providers (**60% -> 90%** schema/budget recovery; **125ms** avg DB persistence in built-in fallback mode), alongside a separate **20-trip live single-provider Gemini run** (**0%** first-pass -> **35%** recovered after retry at **10,766ms** avg / **14,501ms** p95, with **65%** graceful `429`/`503`/timeout fallback to `TravelMate-RuleEngine-v2`).
- **Engineered a grounded Server-Sent Events (SSE) Trip Advisor** in Next.js 16 & Prisma 7 supporting natural-language itinerary edits (`"Make Day 2 cheaper"`, activity swaps, relaxed evening additions) via inspectable unapplied preview diffs committed inside ownership-checked PostgreSQL transactions, protected by PII/key redaction, `<UNTRUSTED_USER_DATA>` prompt-injection fencing, SHA-256 request caching, and global daily Postgres quota counters.
- **Integrated cached live external data adapters** for keyless Open-Meteo forecasts/seasonal archives (CC-BY 4.0), Frankfurter ECB currency conversion (`24h` Postgres TTL cache), and OpenStreetMap Leaflet day-route maps backed by a serialized `1.1s` Nominatim rate queue and strict CSP image-source policies.
- **Built interactive UX and sharing features** including AI generation source badges (`TripGenerationMetadata`), Recharts expense analytics (category donut + daily cost stack), RFC 5545 `.ics` calendar & `jsPDF` exports, revocable tokenized public `/share/[token]` read-only views, dark mode, loading skeletons, and Argon2id authentication.
- **Maintained production CI/CD & verification standards**: **62/62 automated tests passing** (**59** Vitest unit/integration tests achieving **77.17% line coverage** across covered workspace files, plus **3** Playwright Chromium E2E journeys), GitHub Actions Postgres service CI, multi-stage Docker build, and Vercel migration hooks.

---

## LinkedIn Project Post Draft

Excited to share **TravelMate AI** — a full-stack, AI-powered travel planner I engineered to prove you can build resilient, production-grade AI workflows on **100% permanent free-tier infrastructure ($0/month)**.

What happens under the hood when a traveler generates a multi-day budget trip?
1. **4-Stage AI Pipeline & Critic Loop**: Runs Destination Researcher -> Itinerary Builder -> Budget Optimizer -> Deterministic Critic (verifying budget limits, zero duplicate stops, non-overlapping times, and realistic daily hours) with automatic single-pass Zod schema retries and targeted re-planning.
2. **Multi-Provider Failover + Zero-Key Guarantee**: Automatically fails over across Gemini (`gemini-3.8-flash` -> `gemini-3.5-flash-lite` on `404`/`429`) -> Groq Free -> OpenRouter `:free` -> Cloudflare Workers AI -> a built-in planner (`125ms` avg DB persistence; fault-injection tests verify `60% -> 90%` schema/budget recovery; live 20-trip single-provider Gemini run achieved `35%` AI completion with `65%` graceful fallback during `429`/`503`/timeout stress).
3. **Grounded Streaming Diffs**: The SSE Trip Advisor previews proposed edits (`"Make Day 2 cheaper"`) in an interactive diff card before writing anything inside a Prisma transaction.
4. **Live Free Data & Polish**: Cached Open-Meteo weather pacing hints, Frankfurter ECB FX rates, Leaflet + OpenStreetMap route maps, Recharts analytics, dark mode, `.ics` & PDF export, and revocable `/share/[token]` links.
5. **Verified Engineering**: **62 automated tests passing** (**59** Vitest + **3** Playwright E2E) with GitHub Actions PostgreSQL CI & Docker support.

Live Demo: https://travelplanner-ai-seven.vercel.app
Repo: https://github.com/HariCharan366/AI-TravelPlanner-

#NextJS #TypeScript #PostgreSQL #Prisma #GenerativeAI #FullStackEngineering #SoftwareEngineering
